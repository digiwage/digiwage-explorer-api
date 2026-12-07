'use strict'
const {Service}=require('egg')
const assert=require('node:assert/strict')
const TRANSFER='ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const COVERAGE='VERIFIED_CHECKPOINT_TRANSFER_EVENTS_ONLY'
const hash=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s)
function decode(r,token){
 assert(hash(r.transactionId,64)&&hash(r.blockHash,64)&&hash(r.fromHex,40)&&hash(r.toHex,40)&&hash(r.valueHex,64)&&r.address===token.address)
 assert(Number.isInteger(r.blockHeight)&&r.blockHeight<=token.height&&r.blockHeight>=0&&Number.isInteger(r.outputIndex)&&r.outputIndex>=0&&Number.isInteger(r.logIndex)&&r.logIndex>=0)
 return {transactionId:r.transactionId,outputIndex:r.outputIndex,logIndex:r.logIndex,blockHeight:r.blockHeight,blockHash:r.blockHash,timestamp:r.timestamp,token:{address:token.address,name:token.name,symbol:token.symbol,decimals:token.decimals},from:r.fromHex,fromHex:r.fromHex,to:r.toHex,toHex:r.toHex,value:BigInt('0x'+r.valueHex).toString()}
}
class TokenEvents extends Service {
 async read(contract){
  const {ctx}=this, db=ctx.model
  // These routes do not install the optional request transaction middleware.
  // Keep checkpoint validation, COUNT and SELECT in one InnoDB read snapshot.
  if(ctx.state.transaction)return this.readSnapshot(contract)
  return db.transaction({isolationLevel:'REPEATABLE READ'},async tx=>{
   const prior=ctx.state.transaction, had=Object.prototype.hasOwnProperty.call(ctx.state,'transaction')
   ctx.state.transaction=tx
   try{return await this.readSnapshot(contract)}
   catch(e){
    // Do not emit SQL, replacement values or credentials.
    const safe=v=>typeof v==='string'&&/^[A-Za-z0-9_]{1,80}$/.test(v)?v:null
    console.error('DWE_EVENT_FAILURE '+JSON.stringify({name:safe(e.name),code:safe(e.original?.code||e.code),errno:Number.isInteger(e.original?.errno)?e.original.errno:null}))
    throw e
   }finally{if(had)ctx.state.transaction=prior;else delete ctx.state.transaction}
  })
 }
 async readSnapshot(contract){
  const {ctx}=this, db=ctx.model, tx=ctx.state.transaction
  assert(tx,'TOKEN_EVENT_READ_REQUIRES_TRANSACTION')
  const tokens=await ctx.service.tokenCheckpoint.read();if(tokens===null)return null
  const selected=contract?tokens.filter(t=>t.address===contract):tokens;if(!selected.length)return null
  const {limit,offset,reversed}=ctx.state.pagination
  if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0||offset>100000)return {error:'TOKEN_EVENT_PAGINATION_LIMIT'}
  const first=ctx.state.fromBlock??1,last=ctx.state.toBlock??tokens[0].height
  if(!Number.isSafeInteger(first)||!Number.isSafeInteger(last)||first<0||last>tokens[0].height||last<first)return {error:'TOKEN_EVENT_BLOCK_RANGE'}
  const args=[...selected.map(t=>Buffer.from(t.address,'hex')),Buffer.from(TRANSFER,'hex'),first,last]
  const joins=`FROM evm_receipt_log l JOIN evm_receipt r ON r._id=l.receipt_id AND r.block_height=l.block_height JOIN \`transaction\` t ON t._id=r.transaction_id AND t.block_height=r.block_height AND t.index_in_block=r.index_in_block JOIN block b ON b.height=t.block_height JOIN header h ON h.height=b.height AND h.hash=b.hash WHERE l.address IN (${selected.map(()=>'?').join(',')}) AND l.topic1=? AND r.excepted='None' AND LENGTH(l.topic2)=32 AND LENGTH(l.topic3)=32 AND l.topic4 IS NULL AND LEFT(l.topic2,12)=UNHEX(REPEAT('00',12)) AND LEFT(l.topic3,12)=UNHEX(REPEAT('00',12)) AND LENGTH(l.data)=32 AND b.height BETWEEN ? AND ?`
  const query=(sql,replacements)=>db.query(sql,{replacements,type:db.QueryTypes.SELECT,transaction:tx})
  const [{n}]=await query('SELECT COUNT(*) AS n '+joins,args);const totalCount=Number(n);assert(Number.isSafeInteger(totalCount)&&totalCount>=0)
  const direction=reversed===false?'ASC':'DESC'
  const rows=await query('SELECT LOWER(HEX(t.id)) AS transactionId,r.output_index AS outputIndex,l.log_index AS logIndex,b.height AS blockHeight,LOWER(HEX(b.hash)) AS blockHash,h.timestamp,LOWER(HEX(l.address)) AS address,LOWER(HEX(RIGHT(l.topic2,20))) AS fromHex,LOWER(HEX(RIGHT(l.topic3,20))) AS toHex,LOWER(HEX(l.data)) AS valueHex '+joins+` ORDER BY b.height ${direction},t.index_in_block ${direction},r.output_index ${direction},l.log_index ${direction} LIMIT ? OFFSET ?`,[...args,limit,offset])
  assert.equal(rows.length,Math.max(0,Math.min(limit,totalCount-offset)))
  const confirmed=await ctx.service.tokenCheckpoint.read();if(confirmed===null||JSON.stringify(confirmed)!==JSON.stringify(tokens))return null
  return {coverage:COVERAGE,completeTokenHistory:false,holderInventoryComplete:false,height:tokens[0].height,blockHash:tokens[0].blockHash,totalCount,transactions:rows.map(r=>decode(r,selected.find(t=>t.address===r.address)))}
 }
}
TokenEvents.decode=decode
module.exports=TokenEvents
