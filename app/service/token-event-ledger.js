'use strict'
const {Service} = require('egg')
const {createHash} = require('node:crypto')

const coverage = 'CANONICAL_RECEIPT_EVENTS_ONLY'
const kinds = {2:'Transfer',4:'Approval',5:'ApprovalForAll'}
class TokenEventLedger extends Service {
  async owner(contract, tokenId) {
    if (process.env.DWE_TOKEN_EVENT_LEDGER!=='1') return null
    const db=this.ctx.model
    return db.transaction({isolationLevel:'REPEATABLE READ'}, async transaction=>{
      const [job]=await db.query(`SELECT j.height,LOWER(HEX(j.block_hash)) blockHash,j.response_body body,
        LOWER(HEX(j.response_hash)) digest,LOWER(HEX(g.bytecode_sha256sum)) code
        FROM dwe_token_job j JOIN dwe_journal_cursor c
        ON c.id=1 AND c.ordinal=j.ordinal AND c.height=j.height AND c.block_hash=j.block_hash
        JOIN contract g ON g.address=?
        WHERE j.status='COMPLETE' AND OCTET_LENGTH(j.response_body)<=16777216`,
        {type:db.QueryTypes.SELECT,replacements:[contract],transaction})
      if (!job||createHash('sha256').update(job.body).digest('hex')!==job.digest) return null
      const data=JSON.parse(job.body)
      const proof=data.nft_proofs?.find(item=>item.address===contract.toString('hex')&&item.code===job.code)
      if (!proof) return null
      const owner=Object.hasOwn(proof.owners,tokenId)?proof.owners[tokenId]:null
      return {height:job.height,blockHash:job.blockHash,tokenId,owner,
        status:owner?'VERIFIED_OWNER':'OWNER_UNAVAILABLE',coverage:proof.coverage,interface:proof.interface}
    })
  }

  async read(contract) {
    if (process.env.DWE_TOKEN_EVENT_LEDGER!=='1') return null
    const {ctx}=this
    const db=ctx.model
    const {limit,offset}=ctx.state.pagination
    return db.transaction({isolationLevel:'REPEATABLE READ'},async transaction=>{
      const select=(sql,replacements=[])=>db.query(sql,{type:db.QueryTypes.SELECT,transaction,replacements})
      const [tip]=await select(`SELECT h.height,LOWER(HEX(h.block_hash)) hash
        FROM dwe_token_event_cursor h JOIN dwe_journal_cursor j
        ON j.id=h.id AND j.ordinal=h.ordinal AND j.height=h.height AND j.block_hash=h.block_hash
        WHERE h.id=1 AND h.complete=1`)
      if (!tip) return null
      const args=contract?[contract]:[]
      const filter='kind IN (2,4,5)'+(contract?' AND contract_address=?':'')
      const rows=await select(`SELECT height,LOWER(HEX(block_hash)) blockHash,LOWER(HEX(tx_hash)) transactionId,
        tx_index transactionIndex,output_index outputIndex,log_index logIndex,kind,
        LOWER(HEX(contract_address)) contractAddress,LOWER(HEX(actor)) actor,
        LOWER(HEX(recipient)) recipient,LOWER(HEX(value)) value
        FROM dwe_token_event WHERE ${filter}
        ORDER BY height DESC,tx_index DESC,output_index DESC,log_index DESC LIMIT ? OFFSET ?`,
        [...args,limit+1,offset])
      return {height:tip.height,blockHash:tip.hash,coverage,ownerProjection:'UNVERIFIED',
        hasMore:rows.length>limit,events:rows.slice(0,limit).map(({kind,value,...row})=>{
          const numeric=BigInt('0x'+value)
          return {...row,event:kinds[kind],...(kind===5?{approved:numeric===1n}:{tokenId:numeric.toString()})}
        })}
    })
  }
}
module.exports=TokenEventLedger
