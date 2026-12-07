const {Controller} = require('egg')

class WRC20Controller extends Controller {
  async list() {
    const {ctx} = this
    let {totalCount, tokens} = await ctx.service.drc20.listQRC20Tokens()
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
    ctx.assert(ctx.state.token.type === 'qrc20', 404)
    let summary = await ctx.service.token.getQRC20Summary(ctx.state.token.contractAddress)
    ctx.assert(summary, 404)
    ctx.body = summary
  }

  async allTransactions() {
    const {ctx} = this
    let {totalCount, transactions} = await ctx.service.drc20.getAllQRC20TokenTransactions()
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
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'qrc20', 404)
    let {totalCount, transactions} = await ctx.service.drc20.getQRC20TokenTransactions(ctx.state.token.contractAddress)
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
    ctx.assert(ctx.state.token.type === 'qrc20', 404)
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    let result = await ctx.service.token.getIndexedTransfers({
      standard: 'drc20', contractAddress: ctx.state.token.contractAddress, blockFilter: true
    })
    ctx.assert(result, 404, 'token transfers are not indexed')
    ctx.body = result
  }

  async richList() {
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'qrc20', 404)
    let {totalCount, list} = await ctx.service.drc20.getQRC20TokenRichList(ctx.state.token.contractAddress)
    ctx.body = {
      totalCount,
      list: list.map(item => ({
        address: item.address,
        addressHex: item.addressHex,
        balance: item.balance.toString()
      }))
    }
  }
}

module.exports = WRC20Controller
