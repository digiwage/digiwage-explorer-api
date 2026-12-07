'use strict'
// Read-only, same-snapshot evidence. Never changes the canonical writer or SQL type.
const E=require('./token-evidence')
const I=require('./token-inventory-reader')
const N=require('./nft-inventory-proof')
const MAX_HOLDERS=256
function reconcileFungible(samples, rows, total) {
  if(!samples)return 'NO_CURRENT_GETTER_EVIDENCE'
  if(!Number.isSafeInteger(total)||total<0||total>MAX_HOLDERS||rows.length!==total)return 'BOUNDED_COMPARISON_UNAVAILABLE'
  const expected=new Map(),actual=new Map()
  let sum=0n
  try {
    for(const {account,balance} of samples.balances){
      if(!E.hex(account,40)||expected.has(account))return 'GETTER_EVIDENCE_INCONSISTENT'
      E.word(balance);expected.set(account,balance)
    }
    for(const {account,balance} of rows){
      if(!E.hex(account,40)||actual.has(account))return 'EVENT_GETTER_MISMATCH'
      E.word(balance);if(BigInt(balance)<=0n)return 'EVENT_GETTER_MISMATCH'
      actual.set(account,balance);sum+=BigInt(balance)
      if(expected.get(account)!==balance)return 'EVENT_GETTER_MISMATCH'
    }
    for(const [account,balance] of expected)if(BigInt(balance)>0n&&actual.get(account)!==balance)return 'EVENT_GETTER_MISMATCH'
    E.word(samples.totalSupply)
    return sum===BigInt(samples.totalSupply)?'INDEXED_HOLDERS_MATCH_SAMPLED_GETTERS_AND_SUPPLY':'EVENT_GETTER_SUPPLY_MISMATCH'
  } catch(e){if(e.code==='ERR_ASSERTION'||e instanceof TypeError||e instanceof SyntaxError)return 'GETTER_EVIDENCE_INCONSISTENT';throw e}
}
async function read(db, address, tx, includeHistorical=false) {
  const run=async transaction=>{
    const t=await E.tip(db,transaction)
    if(!t)return {checkpoint:null,status:null}
    const q=(sql,args=[])=>E.select(db,sql,args,transaction)
    let checkpoint=null
    try {const e=await E.evidence(db,t,transaction);if(e)checkpoint=(await E.materialized(db,e,transaction)).find(r=>r.address===address)||null}
    catch(e){if(e.code!=='ERR_ASSERTION'&&!(e instanceof SyntaxError))throw e}
    const status={height:t.height,blockHash:t.hash,interface:'UNVERIFIED',fungible:'NO_CURRENT_GETTER_EVIDENCE',eventLedger:'UNAVAILABLE',fungibleInventory:'UNAVAILABLE',nftInventory:'UNAVAILABLE',nftProof:null,completeHolderProjection:false}
    if(checkpoint)status.interface='FUNGIBLE_GETTER_EVIDENCE'
    if(process.env.DWE_TOKEN_EVENT_LEDGER==='1'){
      const [cursor]=await q(`SELECT c.height,LOWER(HEX(c.block_hash)) hash FROM dwe_token_event_cursor c JOIN dwe_journal_cursor j ON j.id=c.id AND j.ordinal=c.ordinal AND j.height=c.height AND j.block_hash=c.block_hash WHERE c.id=1 AND c.complete=1`)
      if(cursor&&Number(cursor.height)===Number(t.height)&&cursor.hash===t.hash){
        status.eventLedger='CANONICAL_RECEIPT_EVENTS_READY'
        const [r]=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ j.ordinal,j.request_body request,j.response_body response,LOWER(HEX(j.request_hash)) requestDigest,LOWER(HEX(j.response_hash)) responseDigest,LOWER(HEX(h.hash_state_root)) stateRoot,LOWER(HEX(h.hash_utxo_root)) utxoRoot,LOWER(HEX(g.bytecode_sha256sum)) code FROM dwe_token_job j JOIN dwe_journal_cursor c ON c.id=1 AND c.ordinal=j.ordinal AND c.height=j.height AND c.block_hash=j.block_hash JOIN header h ON h.height=j.height AND h.hash=j.block_hash JOIN contract g ON g.address=UNHEX(?) JOIN contract_code k ON k.sha256sum=g.bytecode_sha256sum AND UNHEX(SHA2(k.code,256))=g.bytecode_sha256sum WHERE j.status='COMPLETE' AND OCTET_LENGTH(j.request_body)<=16777216 AND OCTET_LENGTH(j.response_body)<=16777216`,[address])
        const proof=N.readProof(r,t,address)
        if(proof){status.interface=checkpoint?'CONFLICTING_GETTER_EVIDENCE':'ERC721_GETTER_EVIDENCE';status.nftProof={coverage:proof.coverage,enumerated:proof.enumerated,totalSupply:proof.totalSupply,verifiedRows:proof.rows.length}}
      }
    }
    if(await I.ready(q,t)){
      const bad=await q('SELECT kind FROM dwe_token_inventory_invalid WHERE contract_address=UNHEX(?)',[address])
      status.fungibleInventory=bad.some(r=>Number(r.kind)===1)?'INCONSISTENT_EVENT_HISTORY':'EVENT_DERIVED_NOT_GETTER_VERIFIED'
      status.nftInventory=bad.some(r=>Number(r.kind)===2)?'INCONSISTENT_EVENT_HISTORY':'EVENT_DERIVED_NOT_GETTER_VERIFIED'
      if(checkpoint&&status.fungibleInventory==='EVENT_DERIVED_NOT_GETTER_VERIFIED'){
        const [count]=await q('SELECT /*+ MAX_EXECUTION_TIME(2000) */ CAST(COUNT(*) AS CHAR) total FROM dwe_token_inventory_entry WHERE kind=1 AND contract_address=UNHEX(?)',[address])
        const total=Number(count.total)
        status.fungible='BOUNDED_COMPARISON_UNAVAILABLE'
        if(Number.isSafeInteger(total)&&total>=0&&total<=MAX_HOLDERS){
          const rows=await q('SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(item)) item,LOWER(HEX(value)) value FROM dwe_token_inventory_entry WHERE kind=1 AND contract_address=UNHEX(?) ORDER BY item LIMIT 257',[address])
          try{status.fungible=reconcileFungible(checkpoint,rows.map(r=>I.decode(r,'fungible')),total)}catch(e){if(e.code!=='ERR_ASSERTION')throw e;status.fungible='EVENT_GETTER_MISMATCH'}
        }
      }else if(checkpoint)status.fungible='EVENT_PROJECTION_UNAVAILABLE'
    }else if(checkpoint)status.fungible='EVENT_PROJECTION_UNAVAILABLE'
    let historicalTokenSnapshot=null
    if(includeHistorical&&!checkpoint){
      // The same repeatable-read transaction holds both the indexed tip and canonical evidence.
      const h=await require('./historical-token-evidence').latest(q,t,address)
      if(h)historicalTokenSnapshot={height:h.height,blockHash:h.hash,indexedHeight:t.height,indexedBlockHash:t.hash,coverage:'HISTORICAL_VERIFIED_SAMPLES_NOT_CURRENT',completeHolderProjection:false,wrc721Complete:false,records:h.records.map(r=>({address:r.address,name:r.name,symbol:r.symbol,decimals:r.decimals,totalSupply:r.supply,balances:Object.entries(r.balances).map(([account,balance])=>({account,balance}))}))}
    }
    return {checkpoint,status,historicalTokenSnapshot}
  }
  return tx?run(tx):db.transaction({isolationLevel:'REPEATABLE READ',readOnly:true},run)
}
module.exports={read,reconcileFungible,MAX_HOLDERS}
