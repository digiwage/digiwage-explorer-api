module.exports = app => {
  app.blockchainInfo = {
    tip: null
  }
  const namespace = app.io.of('/')

  app.messenger.on('egg-ready', () => {
    app.messenger.sendToAgent('blockchain-info')
  })

  app.messenger.on('update-richlist', async () => {
    if (app.config.disableTableUpdates) return
    let ctx = app.createAnonymousContext()
    await ctx.service.balance.updateRichList()
  })

  app.messenger.on('update-qrc20-statistics', async () => {
    if (app.config.disableTableUpdates) return
    let ctx = app.createAnonymousContext()
    await ctx.service.drc20.updateQRC20Statistics()
  })

  // Series served from the indexer's statistics_daily (when present) are not
  // recomputed by the unbounded queries below.
  const indexedStatistics = async ctx => await ctx.service.statistics.getIndexedDays() != null

  app.messenger.on('update-daily-transactions', async () => {
    let ctx = app.createAnonymousContext()
    if (await indexedStatistics(ctx)) return
    let dailyTransactions = await ctx.service.statistics.getDailyTransactions()
    await app.redis.hset(app.name, 'daily-transactions', JSON.stringify(dailyTransactions))
  })

  app.messenger.on('update-block-interval', async () => {
    let ctx = app.createAnonymousContext()
    let blockInterval = await ctx.service.statistics.getBlockIntervalStatistics()
    await app.redis.hset(app.name, 'block-interval', JSON.stringify(blockInterval))
  })

  app.messenger.on('update-address-growth', async () => {
    let ctx = app.createAnonymousContext()
    if (await indexedStatistics(ctx)) return
    let addressGrowth = await ctx.service.statistics.getAddressGrowth()
    await app.redis.hset(app.name, 'address-growth', JSON.stringify(addressGrowth))
  })

  // Chart statistics: recomputed on the same 2 minute cycle, served from redis
  const chartStatistics = {
    'daily-supply': 'getDailySupply',
    'daily-stakers': 'getDailyStakers',
    'daily-contracts': 'getDailyContracts',
    'daily-delegations': 'getDailyDelegations',
    'balance-distribution': 'getBalanceDistribution'
  }
  app.messenger.on('update-chart-statistics', async () => {
    let ctx = app.createAnonymousContext()
    try {
      await ctx.service.statistics.updateDailyStatistics()
    } catch (err) {
      ctx.logger.error('update daily statistics failed', err)
    }
    let indexed = await indexedStatistics(ctx).catch(() => false)
    for (let [key, method] of Object.entries(chartStatistics)) {
      if (indexed && ['daily-supply', 'daily-stakers'].includes(key)) continue
      try {
        let value = await ctx.service.statistics[method]()
        await app.redis.hset(app.name, key, JSON.stringify(value))
      } catch (err) {
        ctx.logger.error(`update ${key} failed`, err)
      }
    }
  })

  app.messenger.on('update-stakeweight', async () => {
    let ctx = app.createAnonymousContext()
    let stakeWeight = await ctx.service.info.getStakeWeight()
    await app.redis.hset(app.name, 'stakeweight', JSON.stringify(stakeWeight))
    namespace.to('blockchain').emit('stakeweight', stakeWeight)
  })

  app.messenger.on('update-feerate', async () => {
    await app.runSchedule('update-feerate')
  })

  app.messenger.on('update-dgpinfo', async () => {
    let ctx = app.createAnonymousContext()
    let dgpInfo = await ctx.service.info.getDGPInfo()
    await app.redis.hset(app.name, 'dgpinfo', JSON.stringify(dgpInfo))
    namespace.to('blockchain').emit('dgpinfo', dgpInfo)
  })

  app.messenger.on('blockchain-info', info => {
    app.blockchainInfo = info
  })
  app.messenger.on('block-tip', tip => {
    app.blockchainInfo.tip = tip
  })
  app.messenger.on('new-block', block => {
    app.blockchainInfo.tip = block
  })
  app.messenger.on('reorg-to-block', block => {
    app.blockchainInfo.tip = block
  })

  app.messenger.on('socket/block-tip', async tip => {
    app.blockchainInfo.tip = tip
    namespace.emit('tip', tip)
    let ctx = app.createAnonymousContext()
    let transactions = (await ctx.service.block.getBlockTransactions(tip.height)).map(id => id.toString('hex'))
    for (let id of transactions) {
      namespace.to(`transaction/${id}`).emit('transaction/confirm', id)
    }
    let list = await ctx.service.block.getBlockAddressTransactions(tip.height)
    for (let i = 0; i < transactions.length; ++i) {
      for (let address of list[i] || []) {
        namespace.to(`address/${address}`).emit('address/transaction', {address, id: transactions[i]})
      }
    }
  })

  app.messenger.on('socket/reorg/block-tip', tip => {
    app.blockchainInfo.tip = tip
    namespace.emit('reorg', tip)
  })

  app.messenger.on('socket/mempool-transaction', async id => {
    id = Buffer.from(id)
    let ctx = app.createAnonymousContext()
    let transaction = await ctx.service.transaction.getTransaction(id)
    if (!transaction) {
      return
    }
    namespace.to('mempool').emit('mempool/transaction', await ctx.service.transaction.transformTransaction(transaction, {brief: true}))
    let addresses = await ctx.service.transaction.getMempoolTransactionAddresses(id)
    for (let address of addresses) {
      namespace.to(`address/${address}`).emit('address/transaction', {address, id: id.toString('hex')})
    }
  })
}
