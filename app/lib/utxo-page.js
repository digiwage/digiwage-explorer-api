"use strict"
const {nativeTip,select} = require('./token-evidence')
const PENDING=0xffffffff
const MAX_EXPORT=100000
const integer = s => (typeof s === 'string' || (typeof s === 'number' && Number.isSafeInteger(s))) && /^(0|[1-9][0-9]*)$/.test(String(s))
const fail = (status,message) => {const e=new Error(message);e.status=status;e.expose=status<500;throw e}
function assert(v,message){if(!v)fail(503,message)}
const where='o.address_id=? AND o.input_height IS NULL AND o.block_height>0'
const order='block_height DESC,output_index DESC,transaction_id DESC'
function normalize(r,height,maturity,exportOnly=false){
  const h=Number(r.blockHeight), i=Number(r.outputIndex), stake=Number(r.isStake)
  assert(typeof r.transactionId==='string'&&/^[0-9a-f]{64}$/.test(r.transactionId)&&integer(r.value)&&
    Number.isSafeInteger(h)&&h>0&&h<=PENDING&&(h===PENDING||h<=height)&&Number.isSafeInteger(i)&&i>=0&&
    (stake===0||stake===1), 'Invalid indexed UTXO')
  if(!exportOnly)assert(typeof r.address==='string'&&typeof r.scriptPubKey==='string'&&/^(?:[0-9a-f]{2})*$/.test(r.scriptPubKey),'Invalid indexed UTXO metadata')
  const confirmations=h===PENDING?0:height-h+1
  return {transactionId:r.transactionId,outputIndex:i,...(exportOnly?{}:{scriptPubKey:r.scriptPubKey,address:r.address}),value:String(r.value),isStake:Boolean(stake),isImmature:maturity==null||h===PENDING?null:Boolean(stake&&confirmations<=maturity),blockHeight:h,confirmations}
}
function units(value){const n=BigInt(value);const frac=(n%100000000n).toString().padStart(8,'0').replace(/0+$/,'');return String(n/100000000n)+(frac?'.'+frac:'')}
async function snapshot(db,chain,ids,maturity,opts={}){
  if(!Array.isArray(ids)||ids.length>1||!ids.every(id=>integer(id)))fail(400,'Select one indexed address')
  const {limit=25,offset=0,exportOnly=false}=opts
  if(!exportOnly&&(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0))fail(400,'Invalid UTXO pagination')
  return db.transaction({isolationLevel:'REPEATABLE READ',readOnly:true},async tx=>{
    const tip=await nativeTip(db,tx,chain);assert(tip&&Number.isSafeInteger(tip.height)&&tip.height>=0&&tip.height<PENDING,'Canonical UTXO tip unavailable')
    const empty={height:tip.height,blockHash:tip.hash,totalCount:0,totalValue:'0',utxos:[]}
    if(!ids.length)return empty
    const q=(sql,args)=>select(db,sql,args,tx)
    const [summary]=await q(`SELECT /*+ MAX_EXECUTION_TIME(8000) */ CAST(COUNT(*) AS CHAR) totalCount,CAST(COALESCE(SUM(o.value),0) AS CHAR) totalValue FROM transaction_output o FORCE INDEX (address) WHERE ${where}`,ids)
    assert(summary&&integer(summary.totalCount)&&integer(summary.totalValue),'Invalid UTXO totals')
    const count=Number(summary.totalCount);assert(Number.isSafeInteger(count),'Invalid UTXO count')
    if(exportOnly&&count>MAX_EXPORT)fail(413,'Full UTXO export exceeds 100000 rows; use page downloads')
    const take=exportOnly?count:Math.min(limit,Math.max(0,count-offset));const skip=exportOnly?0:offset
    if(!take)return {...empty,totalCount:count,totalValue:summary.totalValue}
    // Limit the covering-index scan before retrieving script BLOBs or joining transaction metadata.
    const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(8000) */ LOWER(HEX(t.id)) transactionId,o.output_index outputIndex,
      ${exportOnly?'':'LOWER(HEX(o.scriptpubkey)) scriptPubKey,a.string address,'}CAST(o.value AS CHAR) value,o.is_stake isStake,o.block_height blockHeight
      FROM (SELECT o.transaction_id,o.output_index,o.block_height FROM transaction_output o FORCE INDEX (address)
        WHERE ${where} ORDER BY ${order} LIMIT ? OFFSET ?) p
      JOIN transaction_output o ON o.transaction_id=p.transaction_id AND o.output_index=p.output_index
      LEFT JOIN \`transaction\` t ON t._id=o.transaction_id
      ${exportOnly?'':'LEFT JOIN address a ON a._id=o.address_id'}
      ORDER BY p.block_height DESC,p.output_index DESC,p.transaction_id DESC`,[ids[0],take,skip])
    assert(rows.length===take,'Incomplete UTXO page');const utxos=rows.map(r=>normalize(r,tip.height,maturity,exportOnly))
    const seen=new Set(utxos.map(u=>`${u.transactionId}:${u.outputIndex}`));assert(seen.size===take,'Duplicate indexed UTXO')
    if(exportOnly)assert(utxos.reduce((s,u)=>s+BigInt(u.value),0n)===BigInt(summary.totalValue),'UTXO export total mismatch')
    return {height:tip.height,blockHash:tip.hash,totalCount:count,totalValue:summary.totalValue,utxos}
  })
}
function* csvRows(utxos){
  yield 'txHash,outputIndex,blockHeight,confirmations,kind,valueWage\r\n'
  let chunk=''
  for(const u of utxos){chunk+=[u.transactionId,u.outputIndex,u.blockHeight,u.confirmations,u.isStake?'stake':'regular',units(u.value)].join(',')+'\r\n';if(chunk.length>=65536){yield chunk;chunk=''}}
  if(chunk)yield chunk
}
module.exports={snapshot,csvRows,MAX_EXPORT}
