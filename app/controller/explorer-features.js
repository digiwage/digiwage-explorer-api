'use strict'
const {Controller}=require('egg')
const E=require('../lib/token-evidence')
const I=require('../lib/token-inventory-reader')
const MAX_SPAN=10000
const ordinaryChain = chain => chain === 'digiwage' || chain === 'dwtestnet2026'
function params(raw,allowed){
 if(typeof raw!=='string'||raw.length>2048)throw new Error('INVALID_PARAMETERS')
 const out=Object.create(null)
 if(!raw)return out
 for(const part of raw.split('&')){
  const at=part.indexOf('=');if(at<1)throw new Error('INVALID_PARAMETERS')
  const decode=s=>decodeURIComponent(s.replace(/\+/g,' '))
  const k=decode(part.slice(0,at)),v=decode(part.slice(at+1))
  if(!allowed.includes(k)||Object.hasOwn(out,k)||!v||Array.from(v).some(c => c.charCodeAt(0) <= 31 || c.charCodeAt(0) === 127))throw new Error('INVALID_PARAMETERS')
  out[k]=v
 }
 return out
}
function uint(v,max){if(typeof v!=='string'||!/^(0|[1-9]\d{0,9})$/.test(v)||Number(v)>max)throw new Error('INVALID_PARAMETERS');return Number(v)}
function range(p,height){const to=p.to===undefined?height:uint(p.to,height);const from=p.from===undefined?Math.max(0,to-MAX_SPAN+1):uint(p.from,to);if(to-from>=MAX_SPAN)throw new Error('INVALID_PARAMETERS');return {from,to}}
function page(p){return p.page===undefined?0:uint(p.page,4000)}
function hex(v,n){if(typeof v!=='string'||v.length!==n||!/^[0-9a-f]+$/i.test(v))throw new Error('INVALID_PARAMETERS');return v.toLowerCase()}
class ExplorerFeatures extends Controller{
 async snapshot(allowed,fn){
  const {ctx}=this,db=ctx.model;let p
  try{p=params(ctx.querystring,allowed)}catch(e){ctx.throw(400,'Invalid feature query')}
  try{
   ctx.body=await db.transaction({isolationLevel:'REPEATABLE READ',readOnly:true},async tx=>{
    const t=process.env.DWE_PRIVATE_DEPLOYMENT!=='1'&&ordinaryChain(this.app.chain.name) ? await E.nativeTip(db,tx,this.app.chain) : await (this.app.chain.name === "digiwage" ? E.mainnetTip : E.tip)(db,tx);ctx.assert(t,503,'Canonical indexed checkpoint unavailable')
    const query=(sql,args=[])=>E.select(db,sql,args,tx)
    try{return {height:t.height,blockHash:t.hash,...await fn(p,t,query)}}catch(e){if(e.message==='INVALID_PARAMETERS')ctx.throw(400,'Invalid feature query');throw e}
   })
  }catch(e){if(e.original?.errno===3024||e.parent?.errno===3024)ctx.throw(503,'Feature query exceeded safe budget');throw e}
 }
 async analytics(){return this.snapshot(['from','to'],async(p,t,q)=>{
  const {from,to}=range(p,t.height), args=[from,to]
  const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ FLOOR(h.timestamp/86400) day,COUNT(*) blocks,
   CAST(SUM(b.transactions_count) AS CHAR) transactions,CAST(SUM(b.contract_transactions_count) AS CHAR) contractTransactions,
   CAST(SUM(b.size) AS CHAR) bytes, SUM(CASE WHEN h.stake_prev_transaction_id<>UNHEX(REPEAT('00',32)) AND h.stake_output_index<>4294967295 THEN 1 ELSE 0 END) stakeBlocks,
   AVG(CASE WHEN ph.height IS NOT NULL AND h.timestamp>=ph.timestamp THEN CAST(h.timestamp AS SIGNED)-CAST(ph.timestamp AS SIGNED) ELSE NULL END) intervalSeconds
   FROM block b JOIN header h ON h.height=b.height AND h.hash=b.hash LEFT JOIN header ph ON ph.height=CAST(b.height AS SIGNED)-1 AND ph.hash=h.prev_hash
   WHERE b.height BETWEEN ? AND ? GROUP BY day ORDER BY day`,args)
  const addresses=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ FLOOR(h.timestamp/86400) day,COUNT(*) newAddresses FROM address a JOIN block b ON b.height=a.create_height JOIN header h ON h.height=b.height AND h.hash=b.hash WHERE a.type BETWEEN 1 AND 4 AND b.height BETWEEN ? AND ? GROUP BY day ORDER BY day`,args)
  const producers=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ a.string address,COUNT(*) blocks FROM block b JOIN header h ON h.height=b.height AND h.hash=b.hash JOIN address a ON a._id=b.miner_id WHERE b.height BETWEEN ? AND ? GROUP BY a._id,a.string ORDER BY blocks DESC,a._id LIMIT 50`,args)
  return {coverage:'INDEXED_BLOCK_WINDOW',from,to,rows,addresses,producers}
 })}
 async contracts(){return this.snapshot(['page','type'],async(p,t,q)=>{
  const offset=page(p)*25,types={all:null,evm:'evm',x86:'x86',wrc20:'wrc20',wrc721:'wrc721',dgp:'dgp'},key=p.type||'all';if(!Object.hasOwn(types,key))throw new Error('INVALID_PARAMETERS')
  let filter = ''
   if (key !== 'all') {
     filter = ['evm', 'x86'].includes(key) ? ' WHERE vm=?' : ' WHERE type=?'
   }
   const args = key === 'all' ? [] : [types[key]]
  const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(address)) address,address_string addressString,vm,type,LOWER(HEX(bytecode_sha256sum)) codeHash FROM contract${filter} ORDER BY address LIMIT 26 OFFSET ?`,[...args,offset]);return {coverage:'INDEXED_CONTRACT_CATALOG_UNVERIFIED_INTERFACES',page:page(p),hasMore:rows.length>25,rows:rows.slice(0,25)}
 })}
 async logs(){return this.snapshot(['from','to','page','contract','topic1','topic2','topic3','topic4'],async(p,t,q)=>{
  const {from,to}=range(p,t.height),offset=page(p)*25,args=[from,to],filters=[]
  if(p.contract!==undefined){filters.push('l.address=UNHEX(?)');args.push(hex(p.contract,40))}
  for(const k of ['topic1','topic2','topic3','topic4'])if(p[k]!==undefined){filters.push(`l.${k}=UNHEX(?)`);args.push(hex(p[k],64))}
  const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ b.height,LOWER(HEX(b.hash)) blockHash,LOWER(HEX(tr.id)) transactionId,r.output_index outputIndex,l.log_index logIndex,LOWER(HEX(l.address)) address,LOWER(HEX(l.topic1)) topic1,LOWER(HEX(l.topic2)) topic2,LOWER(HEX(l.topic3)) topic3,LOWER(HEX(l.topic4)) topic4,LOWER(HEX(LEFT(l.data,4096))) data,OCTET_LENGTH(l.data) dataBytes,r.excepted FROM evm_receipt_log l JOIN evm_receipt r ON r._id=l.receipt_id AND r.block_height=l.block_height JOIN \`transaction\` tr ON tr._id=r.transaction_id AND tr.block_height=r.block_height AND tr.index_in_block=r.index_in_block JOIN block b ON b.height=r.block_height JOIN header h ON h.height=b.height AND h.hash=b.hash WHERE b.height BETWEEN ? AND ? ${filters.map(f=>'AND '+f).join(' ')} ORDER BY b.height DESC,r.index_in_block DESC,r.output_index DESC,l.log_index DESC,l._id DESC LIMIT 26 OFFSET ?`,[...args,offset]);return {coverage:'CANONICAL_INDEXED_RECEIPT_LOGS_ONLY',from,to,page:page(p),hasMore:rows.length>25,rows:rows.slice(0,25)}
 })}
  async tokenEvents(){return this.snapshot(['from','to','page','kind','contract','actor','recipient','account'],async(p,t,q)=>{
  const {from,to}=range(p,t.height),offset=page(p)*25,args=[from,to],filters=[]
  const kinds={all:0,'fungible-transfer':1,'nft-transfer':2,'fungible-approval':3,'nft-approval':4,'approval-for-all':5};const kind=p.kind||'all';if(!Object.hasOwn(kinds,kind))throw new Error('INVALID_PARAMETERS')
  if(kinds[kind]){filters.push('e.kind=?');args.push(kinds[kind])}
  for(const [key,col] of [['contract','contract_address'],['actor','actor'],['recipient','recipient']])if(p[key]!==undefined){filters.push(`e.${col}=UNHEX(?)`);args.push(hex(p[key],40))}
  if(p.account!==undefined){if(p.actor!==undefined||p.recipient!==undefined)throw new Error('INVALID_PARAMETERS');const a=hex(p.account,40);filters.push('(e.actor=UNHEX(?) OR e.recipient=UNHEX(?))');args.push(a,a)}
  if(ordinaryChain(this.app.chain.name)){
   if(process.env.DWE_PRIVATE_DEPLOYMENT==='1')return {coverage:'NOT_ACTIVE_AT_INDEXED_CHECKPOINT',from,to,page:page(p),hasMore:false,metadata:null,rows:[]}
   // The live indexer writes decoded receipt events to token_transfer and
   // token_approval. Keep the journal path and its coverage rules separate.
   const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.height,LOWER(HEX(b.hash)) blockHash,LOWER(HEX(tr.id)) transactionId,e.output_index outputIndex,e.log_index logIndex,LOWER(HEX(e.contract_address)) address,e.kind,LOWER(HEX(e.actor)) actor,LOWER(HEX(e.recipient)) recipient,LOWER(HEX(e.value)) value
    FROM (
     SELECT block_height height,transaction_id,index_in_block,output_index,log_index,contract_address,
      CASE standard WHEN 'wrc20' THEN 1 WHEN 'wrc721' THEN 2 END kind,from_address actor,to_address recipient,
      CASE standard WHEN 'wrc20' THEN value WHEN 'wrc721' THEN token_id END value
     FROM token_transfer WHERE block_height BETWEEN ? AND ? AND standard IN ('wrc20','wrc721') AND batch_index=0
     UNION ALL
     SELECT block_height height,transaction_id,index_in_block,output_index,log_index,contract_address,
      CASE type WHEN 'wrc20' THEN 3 WHEN 'wrc721' THEN 4 WHEN 'all' THEN 5 END kind,owner actor,spender recipient,
      CASE type WHEN 'wrc721' THEN token_id ELSE value END value
     FROM token_approval WHERE block_height BETWEEN ? AND ? AND type IN ('wrc20','wrc721','all')
    ) e JOIN \`transaction\` tr ON tr._id=e.transaction_id AND tr.block_height=e.height AND tr.index_in_block=e.index_in_block
    JOIN block b ON b.height=e.height JOIN header h ON h.height=b.height AND h.hash=b.hash
    WHERE e.height BETWEEN ? AND ? AND e.value IS NOT NULL AND (e.kind<>5 OR e.value IN (UNHEX(REPEAT('00',32)),UNHEX(CONCAT(REPEAT('00',31),'01')))) ${filters.map(f=>'AND '+f).join(' ')}
    ORDER BY e.height DESC,e.index_in_block DESC,e.output_index DESC,e.log_index DESC,e.kind DESC,e.transaction_id DESC LIMIT 26 OFFSET ?`,[from,to,from,to,...args,offset]);
   return {coverage:'CANONICAL_INDEXED_TOKEN_EVENT_SHAPES_NOT_OWNERSHIP',from,to,page:page(p),hasMore:rows.length>25,metadata:null,rows:rows.slice(0,25).map(row=>({...row,kind:Number(row.kind),value:BigInt('0x'+row.value).toString()}))}
  }
  const [cursor]=await q(`SELECT c.height,LOWER(HEX(c.block_hash)) hash FROM dwe_token_event_cursor c JOIN dwe_journal_cursor j ON c.id=j.id AND c.ordinal=j.ordinal AND c.height=j.height AND c.block_hash=j.block_hash WHERE c.id=1 AND c.complete=1`)
  this.ctx.assert(process.env.DWE_TOKEN_EVENT_LEDGER==='1'&&cursor&&Number(cursor.height)===Number(t.height)&&cursor.hash===t.hash,503,'Token event checkpoint unavailable')
  const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ e.height,LOWER(HEX(e.block_hash)) blockHash,LOWER(HEX(e.tx_hash)) transactionId,e.output_index outputIndex,e.log_index logIndex,LOWER(HEX(e.contract_address)) address,e.kind,LOWER(HEX(e.actor)) actor,LOWER(HEX(e.recipient)) recipient,LOWER(HEX(e.value)) value FROM dwe_token_event e JOIN block b ON b.height=e.height AND b.hash=e.block_hash JOIN header h ON h.height=b.height AND h.hash=b.hash WHERE e.height BETWEEN ? AND ? ${filters.map(f=>'AND '+f).join(' ')} ORDER BY e.height DESC,e.tx_index DESC,e.output_index DESC,e.log_index DESC LIMIT 26 OFFSET ?`,[...args,offset]);
  let metadata=null
  if(p.contract!==undefined && rows.some(row=>Number(row.kind)===1||Number(row.kind)===3)){
   const address=hex(p.contract,40),h=await require('../lib/historical-token-evidence').latest(q,t,address),rec=h?.records[0]
   if(rec)metadata={address,name:rec.name,symbol:rec.symbol,decimals:rec.decimals,height:h.height,blockHash:h.hash}
  }
  return {coverage:'CANONICAL_TOKEN_EVENT_SHAPES_NOT_OWNERSHIP',from,to,page:page(p),hasMore:rows.length>25,metadata,rows:rows.slice(0,25).map(row=>({...row,value:BigInt('0x'+row.value).toString()}))}
 })}
 async tokenInventory(){return this.snapshot(['contract','kind','page'],async(p,t,q)=>{
  const contract=hex(p.contract,40),kind=p.kind||'fungible',offset=page(p)*25
  if(!['fungible','nft'].includes(kind))throw new Error('INVALID_PARAMETERS')
  if(ordinaryChain(this.app.chain.name)){
   if(process.env.DWE_PRIVATE_DEPLOYMENT==='1')return {coverage:'NOT_ACTIVE_AT_INDEXED_CHECKPOINT',contract,kind,page:page(p),eventStatus:'NOT_ACTIVE_AT_INDEXED_CHECKPOINT',eventTotal:null,hasMore:false,rows:[],projectionSource:'NONE',proof:null,completeHolderProjection:false}
   // These are the ordinary indexer's materialized records, not journal proofs.
   const nft=kind==='nft',table=nft?'wrc721':'wrc20'
   const [known]=await q(`SELECT contract_address FROM ${table} WHERE contract_address=UNHEX(?)`,[contract])
   this.ctx.assert(known,404,'Indexed token contract unavailable')
   const rows=await q(nft?`SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(token_id)) tokenId,LOWER(HEX(holder)) owner FROM wrc721_token WHERE contract_address=UNHEX(?) AND holder<>UNHEX(REPEAT('00',20)) ORDER BY token_id LIMIT 26 OFFSET ?`:`SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(address)) account,LOWER(HEX(balance)) balance FROM wrc20_balance WHERE contract_address=UNHEX(?) AND balance<>UNHEX(REPEAT('00',32)) ORDER BY balance DESC,address ASC LIMIT 26 OFFSET ?`,[contract,offset])
   return {coverage:'INDEXED_TOKEN_INVENTORY_NOT_CONTRACT_STATE_PROOF',contract,kind,page:page(p),hasMore:rows.length>25,rows:rows.slice(0,25).map(r=>nft?{tokenId:BigInt('0x'+r.tokenId).toString(),owner:r.owner}:{account:r.account,balance:BigInt('0x'+r.balance).toString()}),projectionSource:nft?'WRC721_TOKEN':'WRC20_BALANCE',proof:null,completeHolderProjection:false}
  }
  const [c]=await q('SELECT LOWER(HEX(bytecode_sha256sum)) code,vm FROM contract WHERE address=UNHEX(?)',[contract])
  this.ctx.assert(c&&c.vm==='evm',404,'Indexed EVM contract unavailable')
  const [cursor]=process.env.DWE_TOKEN_EVENT_LEDGER==='1'?await q(`SELECT c.height,LOWER(HEX(c.block_hash)) hash FROM dwe_token_event_cursor c JOIN dwe_journal_cursor j ON c.id=j.id AND c.ordinal=j.ordinal AND c.height=j.height AND c.block_hash=j.block_hash WHERE c.id=1 AND c.complete=1`):[]
  let derived={status:'EVENT_LEDGER_UNAVAILABLE',rows:[]}
  let persistent=null
  if(process.env.DWE_TOKEN_INVENTORY_LEDGER==='1'){
   persistent=await I.contractInventory(q,t,contract,kind,offset)
   derived={status:persistent.status,rows:persistent.rows}
  }else if(process.env.DWE_TOKEN_EVENT_LEDGER==='1'&&cursor&&Number(cursor.height)===Number(t.height)&&cursor.hash===t.hash){
   const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(e.actor)) actor,LOWER(HEX(e.recipient)) recipient,LOWER(HEX(e.value)) value FROM dwe_token_event e JOIN block b ON b.height=e.height AND b.hash=e.block_hash JOIN header h ON h.height=b.height AND h.hash=b.hash WHERE e.contract_address=UNHEX(?) AND e.kind=? AND e.height<=? ORDER BY e.height,e.tx_index,e.output_index,e.log_index LIMIT 20001`,[contract,kind==='fungible'?1:2,t.height])
   derived=require('../lib/event-inventory').derive(rows,kind)
  }
  let proof=null
  if(kind==='fungible'){
   const r=await require('../lib/historical-token-evidence').latest(q,t,contract)
   const rec=r?.records[0]
   if(rec){const rows=Object.entries(rec.balances).sort((a, b) => {
      const left = BigInt(a[1])
      const right = BigInt(b[1])
      if (left === right) return a[0].localeCompare(b[0])
      return left > right ? -1 : 1
    }).map(([account,balance])=>({account,balance}));proof={height:r.height,blockHash:r.hash,coverage:'VERIFIED_BALANCE_SAMPLES_NOT_COMPLETE',name:rec.name,symbol:rec.symbol,decimals:rec.decimals,totalSupply:rec.supply,rows,total:rows.length,currentCheckpoint:r.height===t.height&&r.hash===t.hash}}
  }else if(process.env.DWE_TOKEN_EVENT_LEDGER==='1'){
   const [r]=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ j.ordinal,j.request_body request,j.response_body response,LOWER(HEX(j.request_hash)) requestDigest,LOWER(HEX(j.response_hash)) responseDigest,LOWER(HEX(h.hash_state_root)) stateRoot,LOWER(HEX(h.hash_utxo_root)) utxoRoot,LOWER(HEX(g.bytecode_sha256sum)) code FROM dwe_token_job j JOIN dwe_journal_cursor c ON c.id=1 AND c.ordinal=j.ordinal AND c.height=j.height AND c.block_hash=j.block_hash JOIN header h ON h.height=j.height AND h.hash=j.block_hash JOIN contract g ON g.address=UNHEX(?) JOIN contract_code k ON k.sha256sum=g.bytecode_sha256sum AND UNHEX(SHA2(k.code,256))=g.bytecode_sha256sum WHERE j.status='COMPLETE' AND OCTET_LENGTH(j.request_body)<=16777216 AND OCTET_LENGTH(j.response_body)<=16777216`,[contract])
   const p=require('../lib/nft-inventory-proof').readProof(r,t,contract)
   if(p)proof={...p,height:t.height,blockHash:t.hash,total:p.rows.length,currentCheckpoint:true}
  }
   let eventTotal = null
   if (persistent) {
     eventTotal = persistent.total
   } else if (derived.status === 'EVENT_DERIVED_NOT_GETTER_VERIFIED') {
     eventTotal = derived.rows.length
   }
  return {coverage:'TOKEN_EVENT_PROJECTION_AND_SEPARATE_GETTER_EVIDENCE',contract,kind,page:page(p),eventStatus:derived.status,eventTotal,hasMore:(persistent?persistent.hasMore:derived.rows.length>offset+25)||(proof?.rows.length||0)>offset+25,rows:persistent?derived.rows:derived.rows.slice(offset,offset+25),projectionSource:persistent?'PERSISTENT_EVENT_LEDGER':'BOUNDED_EVENT_REPLAY',proof:proof?{...proof,rows:proof.rows.slice(offset,offset+25)}:null,completeHolderProjection:false}
 })}
 async indexedNftOwner(){return this.snapshot(['contract','tokenId'],async(p,t,q)=>{
  this.ctx.assert(ordinaryChain(this.app.chain.name)&&process.env.DWE_PRIVATE_DEPLOYMENT!=='1',404)
  const contract=hex(p.contract,40),id=p.tokenId
  if(typeof id!=='string'||!/^(0|[1-9][0-9]{0,77})$/.test(id)||BigInt(id)>=(1n<<256n))throw new Error('INVALID_PARAMETERS')
  const [known]=await q('SELECT contract_address FROM wrc721 WHERE contract_address=UNHEX(?)',[contract])
  this.ctx.assert(known,404,'Indexed NFT collection unavailable')
  const [r]=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(holder)) owner FROM wrc721_token WHERE contract_address=UNHEX(?) AND token_id=UNHEX(?) AND holder<>UNHEX(REPEAT('00',20)) LIMIT 1`,[contract,BigInt(id).toString(16).padStart(64,'0')])
  return {coverage:'INDEXED_NFT_OWNER_NOT_CONTRACT_STATE_PROOF',contract,tokenId:id,owner:r?.owner??null,status:r?'INDEXED_OWNER':'NO_INDEXED_OWNER'}
 })}
 async walletInventory(){return this.snapshot(['account','kind','page'],async(p,t,q)=>{
  const kind=p.kind||'fungible';if(!['fungible','nft'].includes(kind))throw new Error('INVALID_PARAMETERS')
  const raw=p.account;let account
  if(typeof raw==='string'&&/^[0-9a-f]{40}$/i.test(raw))account=raw.toLowerCase()
  else try{const {Address}=this.app.chainlib.lib;const a=Address.fromString(raw,this.app.chain);if(!a||![Address.PAY_TO_PUBLIC_KEY_HASH,Address.EVM_CONTRACT].includes(a.type)||a.toString()!==raw||a.data.length!==20)throw Error();account=a.data.toString('hex')}catch(e){throw new Error('INVALID_PARAMETERS')}
  if(account==='0'.repeat(40))throw new Error('INVALID_PARAMETERS')
  if(ordinaryChain(this.app.chain.name)){
   if(process.env.DWE_PRIVATE_DEPLOYMENT==='1')return {coverage:'NOT_ACTIVE_AT_INDEXED_CHECKPOINT',account,kind,page:page(p),rows:[],hasMore:false,invalidContractsExcluded:null,completeHolderProjection:false}
   const nft=kind==='nft',offset=page(p)*25
   const rows=await q(nft?`SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(n.contract_address)) contract,LOWER(HEX(n.token_id)) tokenId FROM wrc721_token n JOIN wrc721 t ON t.contract_address=n.contract_address WHERE n.holder=UNHEX(?) ORDER BY n.contract_address,n.token_id LIMIT 26 OFFSET ?`:`SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(b.contract_address)) contract,LOWER(HEX(b.balance)) balance FROM wrc20_balance b JOIN wrc20 t ON t.contract_address=b.contract_address WHERE b.address=UNHEX(?) AND b.balance<>UNHEX(REPEAT('00',32)) ORDER BY b.contract_address LIMIT 26 OFFSET ?`,[account,offset])
   return {coverage:'INDEXED_WALLET_INVENTORY_NOT_CONTRACT_STATE_PROOF',account,kind,page:page(p),rows:rows.slice(0,25).map(r=>nft?{contract:r.contract,tokenId:BigInt('0x'+r.tokenId).toString(),owner:account}:{contract:r.contract,account,balance:BigInt('0x'+r.balance).toString()}),hasMore:rows.length>25,invalidContractsExcluded:null,completeHolderProjection:false,projectionSource:nft?'WRC721_TOKEN':'WRC20_BALANCE'}
  }
  const result=await I.walletInventory(q,t,account,kind,page(p)*25)
  this.ctx.assert(result,503,'Persistent token inventory checkpoint unavailable')
  return {coverage:'EVENT_DERIVED_WALLET_INVENTORY_NOT_CONTRACT_STATE',account,kind,page:page(p),...result,completeHolderProjection:false}
 })}
 async gasUsage(){return this.snapshot(['from','to'],async(p,t,q)=>{
  const {from,to}=range(p,t.height)
  const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ FLOOR(h.timestamp/86400) day,COUNT(*) receipts,CAST(SUM(r.gas_used) AS CHAR) gasUsed,CAST(SUM(CASE WHEN r.excepted='None' THEN 1 ELSE 0 END) AS CHAR) successful,CAST(SUM(CASE WHEN r.excepted<>'None' THEN 1 ELSE 0 END) AS CHAR) failed FROM evm_receipt r JOIN block b ON b.height=r.block_height JOIN header h ON h.height=b.height AND h.hash=b.hash JOIN \`transaction\` tr ON tr._id=r.transaction_id AND tr.block_height=r.block_height AND tr.index_in_block=r.index_in_block WHERE b.height BETWEEN ? AND ? GROUP BY day ORDER BY day`,[from,to])
  return {coverage:'INDEXED_EVM_RECEIPT_GAS_USAGE_ONLY',from,to,rows,minimumGasPrice:null,blockGasLimit:null,feeEstimate:null}
 })}
 async addressHistory(){return this.snapshot(['from','to','page'],async(p,t,q)=>{
  const address=this.ctx.params.address;if(typeof address!=='string'||!/^[A-Za-z0-9]{26,90}$/.test(address))throw new Error('INVALID_PARAMETERS')
  const {Address}=this.app.chainlib.lib;try{const a=Address.fromString(address,this.app.chain);if(!a||![Address.PAY_TO_PUBLIC_KEY_HASH,Address.PAY_TO_SCRIPT_HASH,Address.PAY_TO_WITNESS_KEY_HASH,Address.PAY_TO_WITNESS_SCRIPT_HASH].includes(a.type)||a.toString()!==address)throw Error()}catch(e){throw new Error('INVALID_PARAMETERS')}
  const {from,to}=range(p,t.height),offset=page(p)*25
  if(ordinaryChain(this.app.chain.name)&&process.env.DWE_PRIVATE_DEPLOYMENT!=='1'){
   const result=await this.ctx.service.balance.liveNativeHistoryWindow(q,Number(t.height),address,from,to,offset)
   return {coverage:'INDEXED_NATIVE_LEDGER_RUNNING_TOTAL_NOT_SPENDABLE_PROOF',address,from,to,page:page(p),...result}
  }
  // A running total of the indexed balance-change ledger, not a claim about
  // spendability or consensus UTXO completeness. Compute before pagination.
  const joins=`FROM balance_change c JOIN address a ON a._id=c.address_id AND a.type BETWEEN 1 AND 4 JOIN \`transaction\` tr ON tr._id=c.transaction_id AND tr.block_height=c.block_height AND tr.index_in_block=c.index_in_block JOIN block b ON b.height=c.block_height JOIN header h ON h.height=b.height AND h.hash=b.hash WHERE a.string=?`
  const [opening]=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ CAST(COALESCE(SUM(c.value),0) AS CHAR) balance ${joins} AND b.height<?`,[address,from])
  const rows=await q(`WITH changes AS (SELECT b.height,LOWER(HEX(b.hash)) blockHash,LOWER(HEX(tr.id)) transactionId,c.index_in_block txIndex,c.transaction_id txId,c.address_id addressId,c.value amount ${joins} AND b.height BETWEEN ? AND ?), running AS (SELECT *,SUM(amount) OVER (ORDER BY height,txIndex,txId,addressId ROWS UNBOUNDED PRECEDING) cumulative FROM changes) SELECT /*+ MAX_EXECUTION_TIME(2000) */ height,blockHash,transactionId,CAST(amount AS CHAR) amount,CAST(cumulative+CAST(? AS DECIMAL(65,0)) AS CHAR) runningBalance FROM running ORDER BY height DESC,txIndex DESC,txId DESC,addressId DESC LIMIT 26 OFFSET ?`,[address,from,to,opening.balance,offset]);return {coverage:'INDEXED_NATIVE_LEDGER_RUNNING_TOTAL_NOT_SPENDABLE_PROOF',address,from,to,openingBalance:opening.balance,page:page(p),hasMore:rows.length>25,rows:rows.slice(0,25)}
 })}
}
module.exports=ExplorerFeatures
