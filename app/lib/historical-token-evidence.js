'use strict'
const E=require('./token-evidence')
// Contract-specific fallback over at most 8 recent canonical evidence rows.
// Fetch metadata first; enforce a total decoded body budget. No unbounded JSON scan.
async function latest(q,t,address){
 const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.height,LOWER(HEX(e.block_hash)) hash,LOWER(HEX(e.evidence_hash)) digest,OCTET_LENGTH(e.body) bytes FROM dwe_token_evidence e JOIN block b ON b.height=e.height AND b.hash=e.block_hash JOIN header h ON h.height=b.height AND h.hash=b.hash WHERE e.height<=? ORDER BY e.height DESC LIMIT ${address?8:1}`,[t.height])
 let remaining=16*1024*1024
 for(const r of rows){
  const n=Number(r.bytes);if(!Number.isSafeInteger(n)||n<=0||n>remaining)return null
  remaining-=n
  const [body]=await q('SELECT /*+ MAX_EXECUTION_TIME(2000) */ body FROM dwe_token_evidence WHERE height=? AND block_hash=UNHEX(?) AND evidence_hash=UNHEX(?)',[r.height,r.hash,r.digest])
  if(!body||!Buffer.isBuffer(body.body)||body.body.length!==n)return null
  let doc;try{doc=E.parse(body.body,r.digest)}catch(e){if(e.code==='ERR_ASSERTION'||e instanceof SyntaxError)return null;throw e}
  if(doc.height!==r.height||doc.hash!==r.hash)return null
  const records=address?doc.records.filter(x=>x.address===address):doc.records
  if(records.length)return {height:r.height,hash:r.hash,records}
 }
 return null
}
module.exports={latest}
