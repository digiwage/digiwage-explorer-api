const {Controller} = require('egg')
function unavailable(ctx, error) {
  ctx.status = 503
  ctx.body = {error, coverage: 'UNVERIFIED_INCOMPLETE'}
}

class DRC20Controller extends Controller {
  async list() {
    const {ctx}=this
    const rows=await ctx.service.tokenCheckpoint.read()
    if (rows===null) return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
    const {limit,offset}=ctx.state.pagination
    ctx.body={coverage:'BOUNDED_CHECKPOINT_SAMPLES_NOT_COMPLETE',height:rows[0].height,blockHash:rows[0].blockHash,totalCount:rows.length,tokens:rows.slice(offset,offset+limit).map(({balances,...r})=>r)}
  }

  async eventResponse(contract) {
    const {ctx}=this
    const result=await ctx.service.tokenEvents.read(contract)
    if(result===null)return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
    if(result.error){ctx.status=400;ctx.body={error:result.error};return}
    ctx.body=result
  }
  async allTransactions() {return this.eventResponse(null)}
  async transactions() {
    const token=this.ctx.state.token
    if(!token||!Buffer.isBuffer(token.contractAddress))return unavailable(this.ctx,'COMPLETE_TOKEN_PROJECTION_UNAVAILABLE')
    return this.eventResponse(token.contractAddress.toString('hex'))
  }

  async richList() {
    const {ctx}=this
    const address=ctx.state.token?.contractAddress
    if (!Buffer.isBuffer(address)) return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
    const token=await ctx.service.tokenCheckpoint.forContract(address.toString('hex'))
    if (!token) return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
    const {offset,limit}=ctx.state.pagination
    const holders=token.balances.filter(row=>BigInt(row.balance)>0n).sort((a,b)=>{
      const left=BigInt(a.balance),right=BigInt(b.balance)
      return left===right?a.account.localeCompare(b.account):left>right?-1:1
    })
    ctx.body={
      height:token.height,blockHash:token.blockHash,coverage:'CHECKPOINT_VERIFIED_ADDRESSES_ONLY',
      completeHolderInventory:false,totalCount:holders.length,
      list:holders.slice(offset,offset+limit).map(row=>({address:row.account,balance:row.balance}))
    }
  }

}

module.exports = DRC20Controller
