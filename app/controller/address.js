const {Controller} = require('egg')

function unavailable(ctx, error) {
  ctx.status = 503
  ctx.body = {error, coverage: 'UNVERIFIED_INCOMPLETE'}
}

class AddressController extends Controller {
  async summary() {
    let {ctx} = this
    let {address} = ctx.state
    let summary = await ctx.service.address.getAddressSummary(address.addressIds, address.p2pkhAddressIds, address.rawAddresses)
    ctx.body = {
      balance: summary.balance.toString(),
      totalReceived: summary.totalReceived.toString(),
      totalSent: summary.totalSent.toString(),
      unconfirmed: summary.unconfirmed.toString(),
      staking: summary.staking.toString(),
      mature: summary.mature.toString(),
      wrc20Balances: summary.wrc20Balances.map(item => ({
        address: item.addressHex.toString('hex'),
        addressHex: item.addressHex.toString('hex'),
        name: item.name,
        symbol: item.symbol,
        decimals: item.decimals,
        balance: item.balance.toString(),
        unconfirmed: {
          received: item.unconfirmed.received.toString(),
          sent: item.unconfirmed.sent.toString()
        },
        isUnconfirmed: item.isUnconfirmed
      })),
      wrc721Balances: summary.wrc721Balances.map(item => ({
        address: item.addressHex.toString('hex'),
        addressHex: item.addressHex.toString('hex'),
        name: item.name,
        symbol: item.symbol,
        count: item.count
      })),
      ranking: summary.ranking,
      transactionCount: summary.transactionCount,
      blocksMined: summary.blocksMined,
      firstTransaction: summary.firstTransaction,
      lastTransaction: summary.lastTransaction
    }
  }

  async wrc721Tokens() {
    let {ctx} = this
    const {Address: RawAddress} = this.app.chainlib.lib
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    let hexAddresses = ctx.state.address.rawAddresses
      .filter(address => address.type === RawAddress.PAY_TO_PUBLIC_KEY_HASH)
      .map(address => address.data)
    ctx.body = await ctx.service.token.getAddressWRC721Tokens(hexAddresses)
  }

  // WRC20 / WRC721 transfers in and out of the address (decoded by the
  // indexer), newest first; ?token= restricts to one token contract
  async tokenTransfers() {
    let {ctx} = this
    const {Address: RawAddress} = this.app.chainlib.lib
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    let standard = ctx.params.standard
    let contractAddress = null
    if (ctx.query.token) {
      [contractAddress] = await ctx.service.contract.getContractAddresses([ctx.query.token])
    }
    let parties = ctx.state.address.rawAddresses
      .filter(address => address.type === RawAddress.PAY_TO_PUBLIC_KEY_HASH)
      .map(address => address.data)
    let result = await ctx.service.token.getIndexedTransfers({standard, contractAddress, parties, blockFilter: true})
    ctx.assert(result, 404, 'token transfers are not indexed')
    ctx.body = result
  }

  async internalTransactions() {
    let {ctx} = this
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    ctx.body = await ctx.service.internalTransaction.getAddressInternalTransactions(ctx.state.address.addressIds)
  }

  async exportCSV() {
    let {ctx} = this
    let options = ctx.service.export.parseOptions(ctx.query)
    let {kind} = ctx.params
    if (kind === 'txs') {
      await ctx.service.export.exportTransactions(ctx.state.address, options)
    } else {
      await ctx.service.export.exportTokenTransfers(ctx.state.address, kind.replace('-transfers', ''), options)
    }
  }

  async balance() {
    let {ctx} = this
    let balance = await ctx.service.balance.getBalance(ctx.state.address.addressIds)
    ctx.body = balance.toString()
  }

  async totalReceived() {
    let {ctx} = this
    let {totalReceived} = await ctx.service.balance.getTotalBalanceChanges(ctx.state.address.addressIds)
    ctx.body = totalReceived.toString()
  }

  async totalSent() {
    let {ctx} = this
    let {totalSent} = await ctx.service.balance.getTotalBalanceChanges(ctx.state.address.addressIds)
    ctx.body = totalSent.toString()
  }

  async unconfirmedBalance() {
    let {ctx} = this
    let unconfirmed = await ctx.service.balance.getUnconfirmedBalance(ctx.state.address.addressIds)
    ctx.body = unconfirmed.toString()
  }

  async stakingBalance() {
    let {ctx} = this
    let unconfirmed = await ctx.service.balance.getStakingBalance(ctx.state.address.addressIds)
    ctx.body = unconfirmed.toString()
  }

  async matureBalance() {
    let {ctx} = this
    let unconfirmed = await ctx.service.balance.getMatureBalance(ctx.state.address.p2pkhAddressIds)
    ctx.body = unconfirmed.toString()
  }

  async wrc20TokenBalance() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      const {ctx}=this
      const {Address}=ctx.app.chainlib.lib
      const raw=ctx.state.address.rawAddresses
      if (!(raw.length===1&&raw[0].type===Address.PAY_TO_PUBLIC_KEY_HASH)) return unavailable(ctx,'TOKEN_SAMPLE_UNAVAILABLE')
      const token=await ctx.service.tokenCheckpoint.forContract(ctx.state.token.contractAddress.toString('hex'))
      if (token===undefined) return unavailable(ctx,'TOKEN_CHECKPOINT_UNAVAILABLE')
      const sample=token?.balances.find(b=>b.account===raw[0].data.toString('hex'))
      if (!sample) return unavailable(ctx,'TOKEN_SAMPLE_UNAVAILABLE')
      ctx.body={name:token.name,symbol:token.symbol,decimals:token.decimals,balance:sample.balance,height:token.height,blockHash:token.blockHash,coverage:token.coverage,unconfirmed:null}
      return
    }
    let {ctx} = this
    let {address, token} = ctx.state
    if (token.type !== 'wrc20') {
      ctx.body = {}
    }
    let {name, symbol, decimals, balance, unconfirmed} = await ctx.service.wrc20.getWRC20Balance(address.rawAddresses, token.contractAddress)
    ctx.body = {
      name,
      symbol,
      decimals,
      balance: balance.toString(),
      unconfirmed: {
        received: unconfirmed.received.toString(),
        sent: unconfirmed.sent.toString()
      }
    }
  }

  async transactions() {
    let {ctx} = this
    if (ctx.service.addressHistory.enabled()) {
      ctx.body = await ctx.service.addressHistory.page(false)
      return
    }
    let {address} = ctx.state
    let {totalCount, transactions} = await ctx.service.address.getAddressTransactions(address.addressIds, address.rawAddresses)
    ctx.body = {
      totalCount,
      transactions: transactions.map(id => id.toString('hex'))
    }
  }

  async basicTransactions() {
    let {ctx} = this
    let {totalCount, transactions} = await ctx.service.address.getAddressBasicTransactions(ctx.state.address.addressIds)
    ctx.body = {
      totalCount,
      transactions: transactions.map(transaction => ({
        id: transaction.id.toString('hex'),
        blockHeight: transaction.blockHeight,
        blockHash: transaction.blockHash && transaction.blockHash.toString('hex'),
        timestamp: transaction.timestamp,
        confirmations: transaction.confirmations,
        amount: transaction.amount.toString(),
        inputValue: transaction.inputValue.toString(),
        outputValue: transaction.outputValue.toString(),
        refundValue: transaction.refundValue.toString(),
        fees: transaction.fees.toString(),
        type: transaction.type
      }))
    }
  }

  async contractTransactions() {
    let {ctx} = this
    let {address, contract} = ctx.state
    let {totalCount, transactions} = await ctx.service.address.getAddressContractTransactions(address.rawAddresses, contract)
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
        outputAddress: transaction.outputAddressHex.toString('hex'),
        outputAddressHex: transaction.outputAddressHex.toString('hex'),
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

  async wrc20TokenTransactions() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      return unavailable(this.ctx, 'COMPLETE_TOKEN_PROJECTION_UNAVAILABLE')
    }
    let {ctx} = this
    let {address, token} = ctx.state
    let {totalCount, transactions} = await ctx.service.address.getAddressWRC20TokenTransactions(address.rawAddresses, token)
    ctx.body = {
      totalCount,
      transactions: transactions.map(transaction => ({
        transactionId: transaction.transactionId.toString('hex'),
        outputIndex: transaction.outputIndex,
        blockHeight: transaction.blockHeight,
        blockHash: transaction.blockHash.toString('hex'),
        timestamp: transaction.timestamp,
        confirmations: transaction.confirmations,
        from: transaction.from,
        fromHex: transaction.fromHex && transaction.fromHex.toString('hex'),
        to: transaction.to,
        toHex: transaction.toHex && transaction.toHex.toString('hex'),
        value: transaction.value.toString(),
        amount: transaction.amount.toString()
      }))
    }
  }

  async wrc20TokenMempoolTransactions() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      return unavailable(this.ctx, 'COMPLETE_TOKEN_PROJECTION_UNAVAILABLE')
    }
    let {ctx} = this
    let {address, token} = ctx.state
    let transactions = await ctx.service.address.getAddressWRC20TokenMempoolTransactions(address.rawAddresses, token)
    ctx.body = transactions.map(transaction => ({
      transactionId: transaction.transactionId.toString('hex'),
      outputIndex: transaction.outputIndex,
      from: transaction.from,
      fromHex: transaction.fromHex && transaction.fromHex.toString('hex'),
      to: transaction.to,
      toHex: transaction.toHex && transaction.toHex.toString('hex'),
      value: transaction.value.toString(),
      amount: transaction.amount.toString()
    }))
  }

  async utxoPage() {
    const {ctx} = this
    ctx.assert(ctx.state.address.rawAddresses.length===1,400,'Select one address')
    const {limit,offset}=ctx.state.pagination
    const maturity=await ctx.service.balance.getGeneratedOutputMaturity()
    ctx.body=await require('../lib/utxo-page').snapshot(ctx.model,this.app.chain,ctx.state.address.addressIds,maturity,{limit,offset})
  }

  async utxoExport() {
    const {ctx}=this
    ctx.assert(ctx.state.address.rawAddresses.length===1,400,'Select one address')
    const result=await require('../lib/utxo-page').snapshot(ctx.model,this.app.chain,ctx.state.address.addressIds,null,{exportOnly:true})
    ctx.set('Cache-Control','no-store')
    ctx.set('X-Expected-CSV-Rows',String(result.totalCount))
    ctx.set('X-UTXO-Total-Atomic',result.totalValue)
    ctx.set('X-UTXO-Height',String(result.height))
    ctx.set('X-UTXO-Block-Hash',result.blockHash)
    ctx.attachment(`${ctx.params.address}-utxos.csv`)
    ctx.set('Content-Type','text/csv; charset=utf-8')
    ctx.body=require('node:stream').Readable.from(require('../lib/utxo-page').csvRows(result.utxos),{objectMode:false})
  }

  async utxo() {
    let {ctx} = this
    let utxos = await ctx.service.address.getUTXO(ctx.state.address.addressIds)
    ctx.body = utxos.map(utxo => ({
      transactionId: utxo.transactionId.toString('hex'),
      outputIndex: utxo.outputIndex,
      scriptPubKey: utxo.scriptPubKey.toString('hex'),
      address: utxo.address,
      value: utxo.value.toString(),
      isStake: utxo.isStake,
      isImmature: utxo.isImmature,
      blockHeight: utxo.blockHeight,
      confirmations: utxo.confirmations
    }))
  }

  async historyChart() {
    const {ctx} = this
    ctx.body = await ctx.service.addressHistory.chart(ctx.query.range ?? 'All')
  }

  async historyExport() {
    await this.ctx.service.addressHistory.exportCSV(this.ctx.params.kind)
  }

  async balanceHistory() {
    let {ctx} = this
    if (ctx.service.addressHistory.enabled()) {
      ctx.body = await ctx.service.addressHistory.page(true)
      return
    }
    let {totalCount, transactions} = await ctx.service.balance.getBalanceHistory(ctx.state.address.addressIds)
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
    const {Address} = this.app.chainlib.lib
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
    let hexAddresses = ctx.state.address.rawAddresses
      .filter(address => address.type === Address.PAY_TO_PUBLIC_KEY_HASH)
      .map(address => address.data)
    let {totalCount, transactions} = await ctx.service.wrc20.getWRC20BalanceHistory(hexAddresses, tokenAddress)
    ctx.body = {
      totalCount,
      transactions: transactions.map(tx => ({
        id: tx.id.toString('hex'),
        blockHash: tx.block.hash.toString('hex'),
        blockHeight: tx.block.height,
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
}

module.exports = AddressController
