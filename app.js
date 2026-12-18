const Redis = require('ioredis')
const {Server} = require('socket.io')

module.exports = app => {
  app.blockchainInfo = {
    tip: null
  }
  app.redis = new Redis({...app.config.redis.client, lazyConnect: true, connectTimeout: 5000, maxRetriesPerRequest: 1})
  app.beforeStart(async () => {
    // Sealed journal deployments verify the database identity before serving.
    // Classic deployments (indexer 'start') read the tip from the indexer socket.
    const sealed = process.env.DWE_PRIVATE_DEPLOYMENT === '1'
    if(sealed && app.config.blockchain.chain==='digiwage'){
      const I=require(require('path').join(app.config.indexer.path,'node/services/mainnet-history-identity'))
      await I.requireIdentity(app.model,'4c58abdea3dea620354b351133cdf836edd4c52a289203afb4896379e138f1d9')
      await I.emptyEvm(app.model)
      const t=await require('./app/lib/token-evidence').mainnetTip(app.model)
      if(!t) throw Error('HOLD_LOCAL_TIP')
      app.blockchainInfo.tip={height:Number(t.height),hash:Buffer.from(t.hash,'hex')}
    } else if(sealed && app.config.blockchain.chain==='dwtestnet'){
      const I=require(require('path').join(app.config.indexer.path,'lib/new-testnet-isolation'))
      await I.assertReady(app.model)
      const rows = await I.select(app.model, 'SELECT height, LOWER(HEX(block_hash)) hash FROM dwe_journal_cursor WHERE id=1')
      if (rows.length !== 1) throw Error('HOLD_LOCAL_TIP')
      app.blockchainInfo.tip = {height: Number(rows[0].height), hash: Buffer.from(rows[0].hash, 'hex')}
    }
    if (app.config.nativeDeployment) {
      const path = require('node:path')
      const I = require(path.join(app.config.indexer.path,'lib/native-identity'))
      const Rpc = require(path.join(app.config.indexer.path,'rpc'))
      await I.assertCore(new Rpc(app.config.indexer.rpc),app.chain)
      await I.assertDatabase(app.model,app.chain)
      app.nativeIdentity = Object.freeze({genesis:require('./app/lib/ordinary-network').genesis(app.chain)})
    } else if (app.config.blockchain.chain === 'dwtestnet2026') {
      const assert = require('node:assert/strict')
      assert(!sealed && process.env.DWE_CLASSIC_TESTNET === '1', 'HOLD_CLASSIC_TESTNET_API_MODE')
      assert(app.config.middleware.includes('classicTestnetIdentity'), 'HOLD_CLASSIC_TESTNET_API_MIDDLEWARE')
      const path = require('node:path')
      const I = require(path.join(app.config.indexer.path, 'lib/classic-testnet'))
      const Rpc = require(path.join(app.config.indexer.path, 'rpc'))
      await I.assertCore(new Rpc(app.config.indexer.rpc))
      await I.assertDatabase(app.model)
      app.classicTestnetIdentity = Object.freeze({genesis:I.profile.genesis})
    } else if (process.env.DWE_CLASSIC_TESTNET === '1') {
      throw Error('HOLD_CLASSIC_TESTNET_API_WRONG_CHAIN')
    }
    await app.redis.ping()
  })
  const io = new Server({serveClient: false, maxHttpBufferSize: 65536})
  const namespace = io.of('/')
  app.io = io
  app.once('server', server => io.attach(server))
  app.beforeClose(async () => {
    io.disconnectSockets(true)
    if (io.engine) io.engine.close()
    app.redis.disconnect()
  })
  namespace.on('connection', socket => {
    if (app.blockchainInfo.tip) socket.emit('block-height', app.blockchainInfo.tip.height)
    const acceptable = room => typeof room === 'string' && room.length <= 160
    socket.on('subscribe', (...rooms) => {
      if (rooms.length <= 16 && rooms.every(acceptable) && socket.rooms.size + rooms.length <= 64) socket.join(rooms)
    })
    socket.on('unsubscribe', (...rooms) => {
      if (rooms.length <= 16 && rooms.every(acceptable)) {
        for (const room of rooms) socket.leave(room)
      }
    })
  })

  app.messenger.on('egg-ready', () => {
    app.messenger.sendToAgent('blockchain-info')
  })

  // One bounded maintenance lane per API worker. Duplicate ticks coalesce;
  // foreground requests keep the existing database pool and admission cap.
  const maintenancePending = new Set()
  let maintenanceTail = Promise.resolve()
  const background = (name, task) => app.messenger.on(name, () => {
    if (maintenancePending.has(name)) return
    maintenancePending.add(name)
    maintenanceTail = maintenanceTail.then(task).catch(err => {
      app.logger.error('Explorer maintenance failed: ' + name, err)
    }).finally(() => maintenancePending.delete(name))
  })

  background('update-richlist', async () => {
    if (app.config.disableTableUpdates || process.env.DWE_PRIVATE_DEPLOYMENT === '1') return
    let ctx = app.createAnonymousContext()
    await ctx.service.balance.updateRichList()
  })

  background('update-wrc20-statistics', async () => {
    if (app.config.disableTableUpdates) return
    let ctx = app.createAnonymousContext()
    await ctx.service.wrc20.updateWRC20Statistics()
  })

  // Series served from the indexer's statistics_daily (when present) are not
  // recomputed by the unbounded queries below.
  const indexedStatistics = async ctx => await ctx.service.statistics.getIndexedDays() != null

  background('update-daily-transactions', async () => {
    let ctx = app.createAnonymousContext()
    if (await indexedStatistics(ctx)) return
    let dailyTransactions = await ctx.service.statistics.getDailyTransactions()
    await app.redis.hset(app.name, 'daily-transactions', JSON.stringify(dailyTransactions))
  })

  background('update-block-interval', async () => {
    let ctx = app.createAnonymousContext()
    let blockInterval = await ctx.service.statistics.getBlockIntervalStatistics(true)
    await app.redis.hset(app.name, 'block-interval', JSON.stringify(blockInterval))
  })

  background('update-address-growth', async () => {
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
  background('update-chart-statistics', async () => {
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
