const {Controller} = require('egg')

function unavailable(ctx, error) {
  ctx.status = 503
  ctx.body = {error, coverage: 'UNVERIFIED_INCOMPLETE'}
}

class ContractController extends Controller {
  async summary() {
    const {ctx} = this
    let summary = await ctx.service.contract.getContractSummary(
      ctx.state.contract.contractAddress, ctx.state.contract.addressIds
    )
    // The indexer (a separate process/repo) writes 'wrc20'/'wrc721' verbatim
    // into the contract.type column -- that's the real, already-indexed data
    // and isn't renamed here. Only the public API surface (this response)
    // presents it as WRC-20/WRC-721.
    const publicType = {wrc20: 'wrc20', wrc721: 'wrc721'}[summary.type] || summary.type
    // Journal deployments attach the checkpoint token evidence for the contract.
    const privateMode = process.env.DWE_PRIVATE_DEPLOYMENT === '1'
    const evidence = privateMode ? await require('../lib/contract-token-status').read(ctx.model, summary.addressHex.toString('hex'), ctx.state.transaction, true) : null
    ctx.body = {
      ...(privateMode ? {
        tokenCheckpoint: evidence.checkpoint ?? null,
        tokenCoverage: 'UNVERIFIED_INCOMPLETE',
        tokenStatus: evidence.status,
        historicalTokenSnapshot: evidence.historicalTokenSnapshot ?? null
      } : {}),
      address: summary.addressHex.toString('hex'),
      addressHex: summary.addressHex.toString('hex'),
      vm: summary.vm,
      type: publicType,
      bytecode: summary.bytecode,
      ...summary.type === 'wrc20' ? {
        wrc20: {
          name: summary.wrc20.name,
          symbol: summary.wrc20.symbol,
          decimals: summary.wrc20.decimals,
          totalSupply: summary.wrc20.totalSupply.toString(),
          version: summary.wrc20.version,
          holders: summary.wrc20.holders,
          transactions: summary.wrc20.transactions
        }
      } : {},
      ...summary.type === 'wrc721' ? {
        wrc721: {
          name: summary.wrc721.name,
          symbol: summary.wrc721.symbol,
          totalSupply: summary.wrc721.totalSupply.toString()
        }
      } : {},
      balance: summary.balance.toString(),
      totalReceived: summary.totalReceived.toString(),
      totalSent: summary.totalSent.toString(),
      unconfirmed: summary.unconfirmed.toString(),
      wrc20Balances: summary.wrc20Balances.map(item => ({
        address: item.addressHex.toString('hex'),
        addressHex: item.addressHex.toString('hex'),
        name: item.name,
        symbol: item.symbol,
        decimals: item.decimals,
        balance: item.balance.toString()
      })),
      wrc721Balances: summary.wrc721Balances.map(item => ({
        address: item.addressHex.toString('hex'),
        addressHex: item.addressHex.toString('hex'),
        name: item.name,
        symbol: item.symbol,
        count: item.count
      })),
      transactionCount: summary.transactionCount,
      creator: summary.lifecycle ? summary.lifecycle.creator : null,
      creatorIsContract: summary.lifecycle ? summary.lifecycle.creatorIsContract : false,
      creationTransaction: summary.lifecycle ? summary.lifecycle.transactionId : null,
      creationOutputIndex: summary.lifecycle ? summary.lifecycle.outputIndex : null,
      creationBlockHeight: summary.lifecycle ? summary.lifecycle.blockHeight : null,
      creationTimestamp: summary.lifecycle ? summary.lifecycle.timestamp : null,
      creationApproximate: summary.lifecycle ? summary.lifecycle.approximate : false,
      destructed: summary.lifecycle ? summary.lifecycle.destructed : null,
      destructHeight: summary.lifecycle ? summary.lifecycle.destructHeight : null
    }
  }

  // WRC20 / WRC721 transfers in and out of the contract's own address
  async tokenTransfers() {
    let {ctx} = this
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    let contractAddress = null
    if (ctx.query.token) {
      [contractAddress] = await ctx.service.contract.getContractAddresses([ctx.query.token])
    }
    let result = await ctx.service.token.getIndexedTransfers({
      standard: ctx.params.standard,
      contractAddress,
      parties: [ctx.state.contract.contractAddress],
      blockFilter: true
    })
    ctx.assert(result, 404, 'token transfers are not indexed')
    ctx.body = result
  }

  async internalTransactions() {
    let {ctx} = this
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    ctx.body = await ctx.service.internalTransaction.getAddressInternalTransactions(ctx.state.contract.addressIds)
  }

  async transactions() {
    let {ctx} = this
    let {totalCount, transactions} = await ctx.service.contract.getContractTransactions(
      ctx.state.contract.contractAddress, ctx.state.contract.addressIds
    )
    ctx.body = {
      totalCount,
      transactions: transactions.map(id => id.toString('hex'))
    }
  }

  async basicTransactions() {
    let {ctx} = this
    let {totalCount, transactions} = await ctx.service.contract.getContractBasicTransactions(ctx.state.contract.contractAddress)
    ctx.body = {
      totalCount,
      transactions: transactions.map(transaction => ({
        transactionId: transaction.transactionId.toString('hex'),
        outputIndex: transaction.outputIndex,
        blockHeight: transaction.blockHeight,
        blockHash: transaction.blockHash && transaction.blockHash.toString('hex'),
        timestamp: transaction.timestamp,
        confirmations: transaction.confirmations,
        type: transaction.scriptPubKey.type,
        gasLimit: transaction.scriptPubKey.gasLimit,
        gasPrice: transaction.scriptPubKey.gasPrice,
        byteCode: transaction.scriptPubKey.byteCode.toString('hex'),
        outputValue: transaction.value.toString(),
        sender: transaction.sender.toString(),
        gasUsed: transaction.gasUsed,
        contractAddress: transaction.contractAddressHex.toString('hex'),
        contractAddressHex: transaction.contractAddressHex.toString('hex'),
        excepted: transaction.excepted,
        exceptedMessage: transaction.exceptedMessage,
        evmLogs: transaction.evmLogs.map(log => ({
          address: log.addressHex.toString('hex'),
          addressHex: log.addressHex.toString('hex'),
          topics: log.topics.map(topic => topic.toString('hex')),
          data: log.data.toString('hex')
        }))
      }))
    }
  }

  // Chain-wide feed of every contract call/create, across every contract --
  // not scoped to :contract like the routes above. Same response shape as
  // basicTransactions plus contractAddressString/contractType so a mixed
  // list of different contracts is still readable.
  async allTransactions() {
    let {ctx} = this
    let {totalCount, transactions} = await ctx.service.contract.getAllContractTransactions()
    ctx.body = {
      totalCount,
      transactions: transactions.map(transaction => ({
        transactionId: transaction.transactionId.toString('hex'),
        outputIndex: transaction.outputIndex,
        blockHeight: transaction.blockHeight,
        blockHash: transaction.blockHash && transaction.blockHash.toString('hex'),
        timestamp: transaction.timestamp,
        confirmations: transaction.confirmations,
        type: transaction.scriptPubKey.type,
        gasLimit: transaction.scriptPubKey.gasLimit,
        gasPrice: transaction.scriptPubKey.gasPrice,
        byteCode: transaction.scriptPubKey.byteCode.toString('hex'),
        outputValue: transaction.value.toString(),
        sender: transaction.sender.toString(),
        gasUsed: transaction.gasUsed,
        contractAddress: transaction.contractAddressHex.toString('hex'),
        contractAddressHex: transaction.contractAddressHex.toString('hex'),
        contractAddressString: transaction.contractAddressString,
        contractType: transaction.contractType,
        excepted: transaction.excepted,
        exceptedMessage: transaction.exceptedMessage,
        evmLogs: transaction.evmLogs.map(log => ({
          address: log.addressHex.toString('hex'),
          addressHex: log.addressHex.toString('hex'),
          topics: log.topics.map(topic => topic.toString('hex')),
          data: log.data.toString('hex')
        }))
      }))
    }
  }

  async balanceHistory() {
    let {ctx} = this
    let {totalCount, transactions} = await ctx.service.balance.getBalanceHistory(ctx.state.contract.addressIds, {nonZero: true})
    ctx.body = {
      totalCount,
      transactions: transactions.map(tx => ({
        id: tx.id.toString('hex'),
        ...tx.block ? {
          blockHash: tx.block.hash.toString('hex'),
          blockHeight: tx.block.height,
          timestamp: tx.block.timestamp
        } : {},
        amount: tx.amount.toString(),
        balance: tx.balance.toString()
      }))
    }
  }

  async wrc20BalanceHistory() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      return unavailable(this.ctx, 'COMPLETE_TOKEN_PROJECTION_UNAVAILABLE')
    }
    let {ctx} = this
    let tokenAddress = null
    if (ctx.state.token) {
      if (ctx.state.token.type === 'wrc20') {
        tokenAddress = ctx.state.token.contractAddress
      } else {
        ctx.body = {
          totalCount: 0,
          transactions: []
        }
        return
      }
    }
    let {totalCount, transactions} = await ctx.service.wrc20.getWRC20BalanceHistory([ctx.state.contract.contractAddress], tokenAddress)
    ctx.body = {
      totalCount,
      transactions: transactions.map(tx => ({
        id: tx.id.toString('hex'),
        hash: tx.block.hash.toString('hex'),
        height: tx.block.height,
        timestamp: tx.block.timestamp,
        tokens: tx.tokens.map(item => ({
          address: item.addressHex.toString('hex'),
          addressHex: item.addressHex.toString('hex'),
          name: item.name,
          symbol: item.symbol,
          decimals: item.decimals,
          amount: item.amount.toString(),
          balance: item.balance.toString()
        }))
      }))
    }
  }

  async callContract() {
    const {Address} = this.app.chainlib.lib
    let {ctx} = this
    let {data, sender} = ctx.query
    ctx.assert(ctx.state.contract.vm === 'evm', 400)
    ctx.assert(/^([0-9a-f]{2})+$/i.test(data), 400)
    if (sender != null) {
      try {
        let address = Address.fromString(sender, this.app.chain)
        if ([Address.PAY_TO_PUBLIC_KEY_HASH, Address.CONTRACT, Address.EVM_CONTRACT].includes(address.type)) {
          sender = address.data
        } else {
          ctx.throw(400)
        }
      } catch (err) {
        ctx.throw(400)
      }
    }
    ctx.body = await ctx.service.contract.callContract(ctx.state.contract.contractAddress, data, sender)
  }

  async searchLogs() {
    let {ctx} = this
    let {contract, topic1, topic2, topic3, topic4} = this.ctx.query
    if (contract != null) {
      contract = (await ctx.service.contract.getContractAddresses([contract]))[0]
    }
    if (topic1 != null) {
      if (/^[0-9a-f]{64}$/i.test(topic1)) {
        topic1 = Buffer.from(topic1, 'hex')
      } else {
        ctx.throw(400)
      }
    }
    if (topic2 != null) {
      if (/^[0-9a-f]{64}$/i.test(topic2)) {
        topic2 = Buffer.from(topic2, 'hex')
      } else {
        ctx.throw(400)
      }
    }
    if (topic3 != null) {
      if (/^[0-9a-f]{64}$/i.test(topic3)) {
        topic3 = Buffer.from(topic3, 'hex')
      } else {
        ctx.throw(400)
      }
    }
    if (topic4 != null) {
      if (/^[0-9a-f]{64}$/i.test(topic4)) {
        topic4 = Buffer.from(topic4, 'hex')
      } else {
        ctx.throw(400)
      }
    }

    let {totalCount, logs} = await ctx.service.contract.searchLogs({contract, topic1, topic2, topic3, topic4})
    ctx.body = {
      totalCount,
      logs: logs.map(log => ({
        transactionId: log.transactionId.toString('hex'),
        outputIndex: log.outputIndex,
        blockHash: log.blockHash.toString('hex'),
        blockHeight: log.blockHeight,
        timestamp: log.timestamp,
        sender: log.sender.toString(),
        contractAddress: log.contractAddressHex.toString('hex'),
        contractAddressHex: log.contractAddressHex.toString('hex'),
        address: log.addressHex.toString('hex'),
        addressHex: log.addressHex.toString('hex'),
        topics: log.topics.map(topic => topic.toString('hex')),
        data: log.data.toString('hex')
      }))
    }
  }
}

module.exports = ContractController
