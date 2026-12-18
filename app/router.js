module.exports = app => {
  const {router, controller, middleware} = app
  const addressMiddleware = middleware.address()
  const blockFilterMiddleware = middleware.blockFilter()
  const contractMiddleware = middleware.contract()
  const paginationMiddleware = middleware.pagination()
  const exportLimit = middleware.routeLimit({name: 'export', ...app.config.csvExport.ratelimit}, app)
  const classicTestnet = app.config.blockchain.chain === 'dwtestnet2026' && process.env.DWE_PRIVATE_DEPLOYMENT !== '1'
  const nativeHistory = require('./lib/ordinary-network').native(app.config.blockchain.chain)
  const rankedHistory = nativeHistory && process.env.DWE_ADDRESS_HISTORY === '1'
  if (rankedHistory) {
    router.get('/address/:address/history-chart', addressMiddleware, controller.address.historyChart)
    router.get('/address/:address/history-export/:kind(txs|balance|wrc20|wrc721)', exportLimit, addressMiddleware, controller.address.historyExport)
  }
  const verificationLimit = middleware.routeLimit({name: 'verify', ...app.config.verification.ratelimit}, app)

  // Live mainnet uses the ordinary indexer, not the private checkpoint journal.
  if (process.env.DWE_PRIVATE_DEPLOYMENT === '1' || app.config.blockchain.chain === 'digiwage' || classicTestnet) {
    router.get('/explorer-features/contracts', controller.explorerFeatures.contracts)
    router.get('/explorer-features/logs', controller.explorerFeatures.logs)
    router.get('/explorer-features/token-events', controller.explorerFeatures.tokenEvents)
  }
  if (process.env.DWE_PRIVATE_DEPLOYMENT !== '1' && (app.config.blockchain.chain === 'digiwage' || classicTestnet)) {
    router.get('/explorer-features/token-inventory', controller.explorerFeatures.tokenInventory)
    router.get('/explorer-features/nft-owner', controller.explorerFeatures.indexedNftOwner)
    router.get('/explorer-features/wallet-inventory', controller.explorerFeatures.walletInventory)
    router.get('/explorer-features/analytics', controller.explorerFeatures.analytics)
    router.get('/explorer-features/gas-usage', controller.explorerFeatures.gasUsage)
    router.get('/explorer-features/address/:address/history', controller.explorerFeatures.addressHistory)
  }
  if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
    router.get('/explorer-features/analytics', controller.explorerFeatures.analytics)
    router.get('/explorer-features/token-inventory', controller.explorerFeatures.tokenInventory)
    router.get('/explorer-features/wallet-inventory', controller.explorerFeatures.walletInventory)
    router.get('/explorer-features/gas-usage', controller.explorerFeatures.gasUsage)
    router.get('/explorer-features/address/:address/history', controller.explorerFeatures.addressHistory)
  }
  router.get('/info', controller.info.index)
  router.get('/supply', controller.info.supply)
  router.get('/total-max-supply', controller.info.totalMaxSupply)
  router.get('/circulating-supply', controller.info.circulatingSupply)
  router.get('/feerates', controller.info.feeRates)

  router.get('/blocks', controller.block.list)
  router.get(
    '/block/list',
    paginationMiddleware,
    controller.block.blockList
  )
  router.get(
    '/blocks/forked',
    middleware.pagination({defaultPageSize: 25}),
    controller.block.forked
  )
  router.get('/block/:block', controller.block.block)
  router.get('/raw-block/:block', controller.block.rawBlock)
  router.get('/recent-blocks', controller.block.recent)

  router.get(
    '/tx/list',
    paginationMiddleware,
    controller.transaction.list
  )
  router.get('/tx/:id', controller.transaction.transaction)
  router.get(
    '/tx/:id/internal',
    paginationMiddleware,
    controller.transaction.internal
  )
  router.get('/tx/:id/decoded', controller.transaction.decoded)
  // before /txs/:ids, which would take "pending" as a list of ids
  router.get(
    '/txs/pending',
    middleware.pagination({defaultPageSize: 50}),
    controller.transaction.pending
  )
  router.get(
    '/txs/internal',
    middleware.pagination({defaultPageSize: 25}), blockFilterMiddleware,
    controller.transaction.allInternal
  )
  router.get('/txs/:ids', controller.transaction.transactions)
  router.get('/raw-tx/:id', controller.transaction.rawTransaction)
  router.get('/recent-txs', controller.transaction.recent)
  if (process.env.DWE_PRIVATE_DEPLOYMENT !== '1' && !process.env.CREDENTIALS_DIRECTORY) router.post('/tx/send', controller.transaction.send)

  router.get(
    '/address/:address',
    addressMiddleware,
    controller.address.summary
  )
  router.get(
    '/address/:address/balance',
    addressMiddleware,
    controller.address.balance
  )
  router.get(
    '/address/:address/balance/total-received',
    addressMiddleware,
    controller.address.totalReceived
  )
  router.get(
    '/address/:address/balance/total-sent',
    addressMiddleware,
    controller.address.totalSent
  )
  router.get(
    '/address/:address/balance/unconfirmed',
    addressMiddleware,
    controller.address.unconfirmedBalance
  )
  router.get(
    '/address/:address/balance/staking',
    addressMiddleware,
    controller.address.stakingBalance
  )
  router.get(
    '/address/:address/balance/mature',
    addressMiddleware,
    controller.address.matureBalance
  )
  router.get(
    '/address/:address/wrc20-balance/:token',
    addressMiddleware, middleware.contract('token'),
    controller.address.wrc20TokenBalance
  )
  router.get(
    '/address/:address/txs',
    addressMiddleware, rankedHistory ? middleware.pagination({rankedHistory}) : paginationMiddleware, blockFilterMiddleware,
    controller.address.transactions
  )
  router.get(
    '/address/:address/basic-txs',
    addressMiddleware, paginationMiddleware, blockFilterMiddleware,
    controller.address.basicTransactions
  )
  router.get(
    '/address/:address/contract-txs',
    addressMiddleware, paginationMiddleware, blockFilterMiddleware,
    controller.address.contractTransactions
  )
  router.get(
    '/address/:address/contract-txs/:contract',
    addressMiddleware, contractMiddleware, paginationMiddleware,
    controller.address.contractTransactions
  )
  router.get(
    '/address/:address/wrc20-txs/:token',
    addressMiddleware, middleware.contract('token'), paginationMiddleware,
    controller.address.wrc20TokenTransactions
  )
  router.get(
    '/address/:address/wrc20-mempool-txs/:token',
    addressMiddleware, middleware.contract('token'),
    controller.address.wrc20TokenMempoolTransactions
  )
  router.get(
    '/address/:address/wrc721-tokens',
    addressMiddleware, paginationMiddleware,
    controller.address.wrc721Tokens
  )
  router.get(
    '/address/:address/export/:kind(txs|wrc20-transfers|wrc721-transfers)',
    exportLimit, addressMiddleware,
    controller.address.exportCSV
  )
  router.get(
    '/address/:address/:standard(wrc20|wrc721)-transfers',
    addressMiddleware, middleware.pagination({defaultPageSize: 25}), blockFilterMiddleware,
    controller.address.tokenTransfers
  )
  router.get(
    '/address/:address/internal-txs',
    addressMiddleware, middleware.pagination({defaultPageSize: 25}), blockFilterMiddleware,
    controller.address.internalTransactions
  )
  if (nativeHistory) {
    router.get('/address/:address/utxo-page', addressMiddleware, middleware.pagination({defaultPageSize:25,unspentPage:true}), controller.address.utxoPage)
    router.get('/address/:address/utxo-export', exportLimit, addressMiddleware, controller.address.utxoExport)
  }
  router.get(
    '/address/:address/utxo',
    addressMiddleware,
    controller.address.utxo
  )
  router.get(
    '/address/:address/balance-history',
    addressMiddleware, nativeHistory
      ? middleware.pagination({recentHistoryWindow: true, rankedHistory}) : paginationMiddleware,
    controller.address.balanceHistory
  )
  router.get(
    '/address/:address/wrc20-balance-history',
    addressMiddleware, paginationMiddleware,
    controller.address.wrc20BalanceHistory
  )
  router.get(
    '/address/:address/wrc20-balance-history/:token',
    addressMiddleware, middleware.contract('token'), paginationMiddleware,
    controller.address.wrc20BalanceHistory
  )

  // Chain-wide feed of every contract call/create, across every contract.
  // A distinct top-level path ("contracts", plural) rather than nesting
  // under /contract/ -- /contract/:contract is a 2-segment wildcard route,
  // so a same-depth /contract/txs would collide with it (register order
  // would make "txs" get parsed as a contract address).
  router.get(
    '/contracts/txs',
    paginationMiddleware, blockFilterMiddleware,
    controller.contract.allTransactions
  )
  router.get(
    '/contracts/verified',
    paginationMiddleware,
    controller.verification.list
  )
  router.get('/compilers', controller.verification.compilers)
  router.get(
    '/contract/:contract',
    contractMiddleware,
    controller.contract.summary
  )
  router.post(
    '/contract/:contract/verify',
    verificationLimit, contractMiddleware,
    controller.verification.verify
  )
  router.get(
    '/contract/:contract/source',
    contractMiddleware,
    controller.verification.source
  )
  router.get(
    '/contract/:contract/abi',
    contractMiddleware,
    controller.verification.abi
  )
  router.get(
    '/contract/:contract/txs',
    contractMiddleware, paginationMiddleware, blockFilterMiddleware,
    controller.contract.transactions
  )
  router.get(
    '/contract/:contract/:standard(wrc20|wrc721)-transfers',
    contractMiddleware, middleware.pagination({defaultPageSize: 25}), blockFilterMiddleware,
    controller.contract.tokenTransfers
  )
  router.get(
    '/contract/:contract/internal-txs',
    contractMiddleware, middleware.pagination({defaultPageSize: 25}), blockFilterMiddleware,
    controller.contract.internalTransactions
  )
  router.get(
    '/contract/:contract/basic-txs',
    contractMiddleware, paginationMiddleware, blockFilterMiddleware,
    controller.contract.basicTransactions
  )
  router.get(
    '/contract/:contract/balance-history',
    contractMiddleware, paginationMiddleware,
    controller.contract.balanceHistory
  )
  router.get(
    '/contract/:contract/wrc20-balance-history',
    contractMiddleware, paginationMiddleware,
    controller.contract.wrc20BalanceHistory
  )
  router.get(
    '/contract/:contract/wrc20-balance-history/:token',
    contractMiddleware, middleware.contract('token'), paginationMiddleware,
    controller.contract.wrc20BalanceHistory
  )
  router.get(
    '/contract/:contract/call',
    contractMiddleware,
    controller.contract.callContract
  )
  router.get(
    '/searchlogs',
    paginationMiddleware, blockFilterMiddleware,
    controller.contract.searchLogs
  )
  router.get(
    '/wrc20',
    paginationMiddleware,
    controller.wrc20.list
  )
  router.get(
    '/wrc20/txs',
    paginationMiddleware,
    controller.wrc20.allTransactions
  )
  router.get(
    '/wrc20/:token/txs',
    middleware.contract('token'), paginationMiddleware, blockFilterMiddleware,
    controller.wrc20.transactions
  )
  router.get(
    '/wrc20/:token/transfers',
    middleware.contract('token'), middleware.pagination({defaultPageSize: 25}), blockFilterMiddleware,
    controller.wrc20.transfers
  )
  router.get(
    '/wrc20/:token/rich-list',
    middleware.contract('token'), paginationMiddleware,
    controller.wrc20.richList
  )
  router.get(
    '/wrc20/:token',
    middleware.contract('token'),
    controller.wrc20.summary
  )
  router.get(
    '/wrc721',
    paginationMiddleware,
    controller.wrc721.list
  )
  router.get(
    '/wrc721/transfers',
    paginationMiddleware,
    controller.wrc721.allTransfers
  )
  router.get(
    '/wrc721/:token',
    middleware.contract('token'),
    controller.wrc721.summary
  )
  router.get(
    '/wrc721/:token/holders',
    middleware.contract('token'), paginationMiddleware,
    controller.wrc721.holders
  )
  router.get(
    '/wrc721/:token/inventory',
    middleware.contract('token'), paginationMiddleware,
    controller.wrc721.inventory
  )
  router.get(
    '/wrc721/:token/transfers',
    middleware.contract('token'), paginationMiddleware, blockFilterMiddleware,
    controller.wrc721.transfers
  )
  router.get(
    '/wrc721/:token/token/:tokenId',
    middleware.contract('token'),
    controller.wrc721.tokenInfo
  )

  if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') router.get('/token-snapshot', controller.tokenSnapshot.index)
  router.get('/wrc721/:token/owner/:tokenId',
    middleware.contract('token'), controller.wrc721.owner)
  router.get('/wrc721/:token/txs',
    middleware.contract('token'), paginationMiddleware, controller.wrc721.transactions)
  router.get(`/search`, controller.misc.classify)
  router.get(
    '/misc/rich-list',
    paginationMiddleware,
    controller.misc.richList
  )
  router.get(
    '/misc/biggest-miners',
    paginationMiddleware,
    controller.misc.biggestMiners
  )
  router.get('/misc/prices', controller.misc.prices)
  router.get('/misc/method/:selector', controller.misc.method)
  router.get('/misc/event/:topic', controller.misc.event)

  router.get('/stats/summary', controller.statistics.summary)
  router.get('/stats/daily-transactions', controller.statistics.dailyTransactions)
  router.get('/stats/block-interval', controller.statistics.blockInterval)
  router.get('/stats/address-growth', controller.statistics.addressGrowth)
  router.get(
    '/stats/:name(daily-blocks|daily-supply|daily-stakers|daily-contracts|daily-delegations|balance-distribution)',
    controller.statistics.chart
  )
  router.get(
    '/stats/:name(daily-block-size|daily-block-time|daily-fees|daily-gas-used|daily-new-contracts|daily-active-addresses|daily-token-transfers|daily-new-tokens|daily-staking-rewards)',
    controller.statistics.daily
  )


  // Insight-API-compatible surface, for light wallets (their Insight
  // client) that expect this exact path/response shape rather than
  // digiwage-explorer-api's own native routes above. See app/controller/insight.js.
  router.get(
    '/insight-api/addr/:address/utxo',
    addressMiddleware,
    controller.insight.utxo
  )
  router.get(
    '/insight-api/addr/:address',
    addressMiddleware,
    controller.insight.addressInfo
  )
  router.get('/insight-api/tx/:id', controller.insight.transactionInfo)
  router.get('/insight-api/txs/', controller.insight.transactions)
  if (process.env.DWE_PRIVATE_DEPLOYMENT !== '1' && !process.env.CREDENTIALS_DIRECTORY) router.post('/insight-api/tx/send', controller.transaction.send)
  router.get('/insight-api/utils/estimatefee', controller.insight.estimateFee)
  // The wallet's Insight client calls this exact path (data as a path
  // segment, not a query param) for read-only contract calls. Reuses the
  // same contract() middleware as /contract/:contract/call above, just
  // keyed off :address instead of :contract to match this path shape.
  router.get(
    '/insight-api/contracts/:address/hash/:data/call',
    middleware.contract('address'),
    controller.insight.contractCall
  )
}
