'use strict'
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const GENESIS='000009c2139d4224dcf7e8c8bfd4199a6ab46f29645587d718a19c1bde7e76fc'
const COVERAGE='BOUNDED_CHECKPOINT_SAMPLES_NOT_COMPLETE'
const sha=b=>createHash('sha256').update(b).digest('hex')
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s)
const word=s=>{assert(typeof s==='string'&&/^(0|[1-9][0-9]{0,77})$/.test(s));const n=BigInt(s);assert(n<2n**256n);return n.toString(16).padStart(64,'0')}
const select=(db,sql,replacements=[],transaction)=>db.query(sql,{replacements,type:db.QueryTypes.SELECT,transaction})
function parse(bytes,digest){
 assert(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<=16*1024*1024&&hex(digest,64)&&sha(bytes)===digest,'HOLD_EVIDENCE_DIGEST')
 const text=bytes.toString('utf8');assert(Buffer.from(text,'utf8').equals(bytes));const d=JSON.parse(text);assert(d&&typeof d==='object');assert(Number.isSafeInteger(d.height)&&d.height>=0&&hex(d.hash,64)&&d.complete_holder_projection===false&&d.wrc721_complete===false)
 assert(d.contracts&&Object.getPrototypeOf(d.contracts)===Object.prototype&&Array.isArray(d.receipt_rows)&&Array.isArray(d.logs))
 assert(Array.isArray(d.records)&&d.records.length>0&&d.records.length<=1000)
 const seen=new Set();let samples=0
 for(const r of d.records){
  assert(r&&typeof r==='object');assert(hex(r.address,40)&&hex(r.code,64)&&!seen.has(r.address)&&d.contracts[r.address]?.code===r.code);seen.add(r.address)
  for(const s of [r.name,r.symbol])assert(typeof s==='string'&&Buffer.byteLength(s)>0&&Buffer.byteLength(s)<=512)
  assert(Number.isInteger(r.decimals)&&r.decimals>=0&&r.decimals<=255);word(r.supply)
  assert(r.balances&&Object.getPrototypeOf(r.balances)===Object.prototype&&Object.keys(r.balances).length>0)
  for(const [a,v] of Object.entries(r.balances)){assert(hex(a,40));word(v);samples++}
 }
 assert(samples<=10000)
 return d
}
async function tip(db,tx){
 const rows=await select(db,`SELECT t.service,t.height,LOWER(HEX(t.hash)) hash FROM tip t JOIN block b ON b.height=t.height AND b.hash=t.hash JOIN block g ON g.height=0 AND g.hash=UNHEX(?) WHERE t.service IN ('block','transaction','contract') ORDER BY t.service`,[GENESIS],tx)
 if(rows.length!==3||rows.map(r=>r.service).join(',')!=='block,contract,transaction'||!rows.every(r=>r.height===rows[0].height&&r.hash===rows[0].hash))return null
 return {height:rows[0].height,hash:rows[0].hash}
}
async function classicTestnetTip(db,tx){
 const t=await tip(db,tx)
 if(!t)return null
 const rows=await select(db,'SELECT LOWER(HEX(hash)) hash FROM header WHERE height=? AND hash=UNHEX(?)',[t.height,t.hash],tx)
 return rows.length===1&&rows[0].hash===t.hash?t:null
}
async function nativeTip(db,tx,chain){
 const g=require('./ordinary-network').genesis(chain)
 const rows=await select(db,`SELECT t.service,t.height,LOWER(HEX(t.hash)) hash FROM tip t
 JOIN block b ON b.height=t.height AND b.hash=t.hash
 JOIN header h ON h.height=b.height AND h.hash=b.hash
 JOIN block g ON g.height=0 AND g.hash=UNHEX(?)
 WHERE t.service IN ('block','transaction','contract') ORDER BY t.service`,[g],tx)
 if(rows.map(r=>r.service).join(',')!=='block,contract,transaction'||!rows.every(r=>r.height===rows[0].height&&r.hash===rows[0].hash))return null
 return {height:rows[0].height,hash:rows[0].hash}
}
async function mainnetTip(db,tx,includeHeader=true){
 const GENESIS="000009f854e700ab62642c7d3e94be65a1d8c112384f5edfb4b2b3fa3fecaef6"
 const rows=await select(db,`SELECT t.service,t.height,LOWER(HEX(t.hash)) hash FROM tip t JOIN block b ON b.height=t.height AND b.hash=t.hash JOIN block g ON g.height=0 AND g.hash=UNHEX(?) WHERE t.service IN ('block','transaction','contract'${includeHeader ? ",'header'" : ''}) ORDER BY t.service`,[GENESIS],tx)
 if(rows.map(r=>r.service).join(',')!==(includeHeader?'block,contract,header,transaction':'block,contract,transaction')||!rows.every(r=>r.height===rows[0].height&&r.hash===rows[0].hash))return null
 return {height:rows[0].height,hash:rows[0].hash}
}
async function evidence(db,t,tx){
 const rows=await select(db,'SELECT height,LOWER(HEX(block_hash)) hash,LOWER(HEX(evidence_hash)) digest,body FROM dwe_token_evidence WHERE height=? AND block_hash=UNHEX(?)',[t.height,t.hash],tx)
 if(!rows.length)return null
 assert(rows.length===1);const row=rows[0],doc=parse(row.body,row.digest);assert(doc.height===t.height&&doc.hash===t.hash&&row.height===t.height&&row.hash===t.hash)
 return {doc,digest:row.digest,bytes:row.body}
}
function decode(rows,e){
 const {doc,digest}=e,expected=new Map(doc.records.map(r=>[r.address,r])),seen=new Set(),map=new Map()
 assert(rows.length===doc.records.reduce((n,r)=>n+Object.keys(r.balances).length,0))
 for(const r of rows){
  const x=expected.get(r.address),key=r.address+':'+r.account
  assert(x&&!seen.has(key)&&Object.hasOwn(x.balances,r.account)&&r.height===doc.height&&r.blockHash===doc.hash&&r.evidence===digest&&r.code===x.code&&Buffer.isBuffer(r.name)&&r.name.equals(Buffer.from(x.name))&&Buffer.isBuffer(r.symbol)&&r.symbol.equals(Buffer.from(x.symbol))&&r.decimals===x.decimals&&r.totalSupply===word(x.supply)&&r.balance===word(x.balances[r.account])&&r.version===null)
  seen.add(key)
  if(!map.has(r.address))map.set(r.address,{address:r.address,addressHex:r.address,name:x.name,symbol:x.symbol,decimals:x.decimals,totalSupply:x.supply,version:null,holders:null,transactions:null,height:doc.height,blockHash:doc.hash,coverage:COVERAGE,balances:[]})
  map.get(r.address).balances.push({account:r.account,balance:x.balances[r.account]})
 }
 return [...map.values()]
}
async function counts(db,tx){
 const [r]=await select(db,`SELECT (SELECT COUNT(*) FROM wrc20) metadata,(SELECT COUNT(*) FROM dwe_token_checkpoint) checkpoints,(SELECT COUNT(*) FROM dwe_token_sample) samples`,[],tx)
 return Object.fromEntries(Object.entries(r).map(([k,v])=>[k,Number(v)]))
}
async function materialized(db,e,tx){
 const rows=await select(db,`SELECT LOWER(HEX(q.contract_address)) address,q.name,q.symbol,q.decimals,q.version,LOWER(HEX(q.total_supply)) totalSupply,LOWER(HEX(p.code_hash)) code,p.height,LOWER(HEX(p.block_hash)) blockHash,LOWER(HEX(p.evidence_hash)) evidence,LOWER(HEX(s.address)) account,LOWER(HEX(s.balance)) balance FROM wrc20 q JOIN dwe_token_checkpoint p USING(contract_address) JOIN dwe_token_sample s USING(contract_address) JOIN contract c ON c.address=q.contract_address AND c.bytecode_sha256sum=p.code_hash JOIN contract_code cc ON cc.sha256sum=p.code_hash AND UNHEX(SHA2(cc.code,256))=p.code_hash ORDER BY q.contract_address,s.address LIMIT 10001`,[],tx)
 const n=await counts(db,tx)
 assert(n.metadata===e.doc.records.length&&n.checkpoints===n.metadata&&n.samples===rows.length)
 return decode(rows,e)
}
module.exports={nativeTip,classicTestnetTip,mainnetTip,GENESIS,COVERAGE,sha,hex,word,select,parse,tip,evidence,decode,counts,materialized}
