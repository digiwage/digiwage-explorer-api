const {Controller} = require('egg')

function unavailable(ctx, error) {
  ctx.status = 503
  ctx.body = {error, coverage: 'UNVERIFIED_INCOMPLETE'}
}

class WRC20Controller extends Controller {
  async list() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      const {ctx}=this
      const rows=await ctx.service.tokenCheckpoint.read()
      if (rows===null) return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
      const {limit,offset}=ctx.state.pagination
      ctx.body={coverage:'BOUNDED_CHECKPOINT_SAMPLES_NOT_COMPLETE',height:rows[0].height,blockHash:rows[0].blockHash,totalCount:rows.length,tokens:rows.slice(offset,offset+limit).map(({balances,...r})=>r)}
      return
    }
    const {ctx} = this
    let {totalCount, tokens} = await ctx.service.wrc20.listWRC20Tokens()
    ctx.body = {
      totalCount,
      tokens: tokens.map(item => ({
        address: item.addressHex.toString('hex'),
        addressHex: item.addressHex.toString('hex'),
        name: item.name,
        symbol: item.symbol,
        decimals: item.decimals,
        totalSupply: item.totalSupply.toString(),
        version: item.version,
        holders: item.holders,
        transactions: item.transactions
      }))
    }
  }

  async summary() {
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc20', 404)
    let summary = await ctx.service.token.getWRC20Summary(ctx.state.token.contractAddress)
    ctx.assert(summary, 404)
    ctx.body = summary
  }

  async allTransactions() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      return this.eventResponse(null)
    }
    const {ctx} = this
    let {totalCount, transactions} = await ctx.service.wrc20.getAllWRC20TokenTransactions()
    ctx.body = {
      totalCount,
      transactions: transactions.map(transaction => ({
        transactionId: transaction.transactionId.toString('hex'),
        outputIndex: transaction.outputIndex,
        blockHeight: transaction.blockHeight,
        blockHash: transaction.blockHash.toString('hex'),
        timestamp: transaction.timestamp,
        token: {
          name: transaction.token.name,
          symbol: transaction.token.symbol,
          decimals: transaction.token.decimals
        },
        from: transaction.from,
        fromHex: transaction.fromHex && transaction.fromHex.toString('hex'),
        to: transaction.to,
        toHex: transaction.toHex && transaction.toHex.toString('hex'),
        value: transaction.value.toString()
      }))
    }
  }

  async transactions() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      const token=this.ctx.state.token
      if(!token||!Buffer.isBuffer(token.contractAddress))return unavailable(this.ctx,'COMPLETE_TOKEN_PROJECTION_UNAVAILABLE')
      return this.eventResponse(token.contractAddress.toString('hex'))
    }
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc20', 404)
    let {totalCount, transactions} = await ctx.service.wrc20.getWRC20TokenTransactions(ctx.state.token.contractAddress)
    ctx.body = {
      totalCount,
      transactions: transactions.map(transaction => ({
        transactionId: transaction.transactionId.toString('hex'),
        outputIndex: transaction.outputIndex,
        blockHeight: transaction.blockHeight,
        blockHash: transaction.blockHash.toString('hex'),
        timestamp: transaction.timestamp,
        from: transaction.from,
        fromHex: transaction.fromHex && transaction.fromHex.toString('hex'),
        to: transaction.to,
        toHex: transaction.toHex && transaction.toHex.toString('hex'),
        value: transaction.value.toString()
      }))
    }
  }

  // decoded transfers of one WRC20 token (indexer table token_transfer)
  async transfers() {
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc20', 404)
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    let result = await ctx.service.token.getIndexedTransfers({
      standard: 'wrc20', contractAddress: ctx.state.token.contractAddress, blockFilter: true
    })
    ctx.assert(result, 404, 'token transfers are not indexed')
    ctx.body = result
  }

  async richList() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      const {ctx}=this
      const address=ctx.state.token?.contractAddress
      if (!Buffer.isBuffer(address)) return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
      const token=await ctx.service.tokenCheckpoint.forContract(address.toString('hex'))
      if (!token) return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
      const {offset,limit}=ctx.state.pagination
      const holders=token.balances.filter(row=>BigInt(row.balance)>0n).sort((a,b)=>{
        const left=BigInt(a.balance),right=BigInt(b.balance)
        if (left === right) return a.account.localeCompare(b.account)
         return left > right ? -1 : 1
      })
      ctx.body={
        height:token.height,blockHash:token.blockHash,coverage:'CHECKPOINT_VERIFIED_ADDRESSES_ONLY',
        completeHolderInventory:false,totalCount:holders.length,
        list:holders.slice(offset,offset+limit).map(row=>({address:row.account,balance:row.balance}))
      }
      return
    }
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc20', 404)
    let {totalCount, list} = await ctx.service.wrc20.getWRC20TokenRichList(ctx.state.token.contractAddress)
    ctx.body = {
      totalCount,
      list: list.map(item => ({
        address: item.address,
        addressHex: item.addressHex,
        balance: item.balance.toString()
      }))
    }
  }

  // Checkpoint-verified transfer events (journal deployments)
  async eventResponse(contract) {
    const {ctx}=this
    const result=await ctx.service.tokenEvents.read(contract)
    if(result===null)return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
    if(result.error){ctx.status=400;ctx.body={error:result.error};return}
    ctx.body=result
  }
}

module.exports = WRC20Controller
