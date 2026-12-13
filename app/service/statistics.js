const {Service} = require('egg')
const aggregate = require('../lib/canonical-aggregate')

async function serialQueries(tasks) {
  const rows = []
  for (const task of tasks) rows.push(await task())
  return rows
}

const DAY = 86400
// a day is stored for good once the tip is this far past its end (reorgs)
const SETTLE_SECONDS = 3600
const TRANSFER_TOPIC = Buffer.from('ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', 'hex')
// blocks behind the tip that are summed into the stored running totals
const TOTALS_CONFIRMATIONS = 100

class StatisticsService extends Service {
  async getDailyTransactions() {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let result = await db.query(sql`
      SELECT
        FLOOR(header.timestamp / 86400) AS date,
        SUM(block.transactions_count) AS transactionsCount,
        SUM(block.contract_transactions_count) AS contractTransactionsCount
      FROM header, block
      WHERE header.height = block.height
      GROUP BY date
      ORDER BY date ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return result.map(({date, transactionsCount, contractTransactionsCount}) => ({
      timestamp: date * 86400,
      transactionsCount,
      contractTransactionsCount
    }))
  }

  async getBlockIntervalStatistics(allowRebuild = false) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const tip = this.app.blockchainInfo.tip.height
    const fast = await aggregate.intervalRows(this.ctx, tip, allowRebuild)
    if (fast != null) return fast
    let result = await db.query(sql`
      SELECT CAST(header.timestamp AS SIGNED) - CAST(prev_header.timestamp AS SIGNED) AS blockInterval, COUNT(*) AS count FROM header
      INNER JOIN header prev_header ON prev_header.height = header.height - 1
      WHERE header.height > 5001 AND header.height <= ${tip}
      GROUP BY blockInterval
      ORDER BY blockInterval ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    const total = result.reduce((sum, row) => sum + Number(row.count), 0)
    return result.map(({blockInterval, count}) => ({interval: Number(blockInterval), count: Number(count), percentage: total ? Number(count) / total : 0}))
  }

  async getAddressGrowth() {
    const db = this.ctx.model
    const {Address} = db
    const {sql} = this.ctx.helper
    let result = await db.query(sql`
      SELECT FLOOR(header.timestamp / 86400) AS date, COUNT(*) AS count FROM address, header
      WHERE address.create_height = header.height AND address.type < ${Address.parseType('contract')}
      GROUP BY date
      ORDER BY date ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let sum = 0
    return result.map(({date, count}) => {
      sum += count
      return {
        timestamp: date * 86400,
        count: sum
      }
    })
  }

  // ---- Per-day statistics, computed incrementally ----
  // Every metric of a day is computed once, from height-indexed tables
  // restricted to that day's block range, and kept in one redis hash
  // (field = day number). Settled days are never recomputed; the days not
  // yet settled are recomputed on every update into the field "recent".
  // An update processes at most `statistics.daysPerRun` settled days, so the
  // first backfill of a long chain is spread over several update cycles.

  get dailyKey() {
    return `${this.app.name}:daily-stats`
  }

  async updateDailyStatistics() {
    const db = this.ctx.model
    const {Header} = db
    const {sql} = this.ctx.helper
    const {gte: $gte} = this.app.Sequelize.Op
    let tip = this.app.blockchainInfo.tip
    if (!tip) return
    let tipHeader = await Header.findOne({where: {height: tip.height}, attributes: ['timestamp']})
    if (!tipHeader) return
    let {daysPerRun = 60} = this.app.config.statistics || {}
    // days before this one are settled
    let settledUntil = Math.floor((tipHeader.timestamp - SETTLE_SECONDS) / DAY)
    let meta = JSON.parse(await this.app.redis.hget(this.dailyKey, 'meta') || 'null') || {nextDay: 0}
    let nextDay = meta.nextDay
    let processed = 0
    while (nextDay < settledUntil && processed < daysPerRun) {
      // skip spans without blocks (e.g. between genesis and the first block)
      let [{first}] = await db.query(sql`
        SELECT MIN(timestamp) AS first FROM header WHERE timestamp >= ${nextDay * DAY}
      `, {type: db.QueryTypes.SELECT})
      if (first == null) break
      let startDay = Math.max(nextDay, Math.floor(first / DAY))
      if (startDay >= settledUntil) {
        nextDay = startDay
        break
      }
      let endDay = Math.min(settledUntil, startDay + Math.min(30, daysPerRun - processed))
      let days = await this.computeDays(startDay, endDay)
      let fields = []
      for (let [day, value] of days) fields.push(String(day), JSON.stringify(value))
      if (fields.length) await this.app.redis.hset(this.dailyKey, ...fields)
      processed += endDay - startDay
      nextDay = endDay
      await this.app.redis.hset(this.dailyKey, 'meta', JSON.stringify({nextDay}))
    }
    let recent = []
    if (nextDay >= settledUntil) {
      let latest = await Header.count({where: {timestamp: {[$gte]: nextDay * DAY}}})
      if (latest > 0) {
        recent = [...(await this.computeDays(nextDay, Math.floor(tipHeader.timestamp / DAY) + 1)).entries()]
      }
    }
    await this.app.redis.hset(this.dailyKey, 'recent', JSON.stringify(recent))
  }

  // Metrics of the blocks with timestamps in days [startDay, endDay)
  async computeDays(startDay, endDay) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const {Address} = db
    const query = text => db.query(text, {type: db.QueryTypes.SELECT})
    let start = startDay * DAY
    let end = endDay * DAY
    let [range] = await query(sql`
      SELECT MIN(height) AS low, MAX(height) AS high FROM header WHERE timestamp >= ${start} AND timestamp < ${end}
    `)
    let result = new Map()
    if (range.low == null) return result
    let {low, high} = range
    let lastPoW = Number.isFinite(this.app.chain.lastPoWBlockHeight) ? this.app.chain.lastPoWBlockHeight : -1
    let inDay = column => ({raw: sql`${{raw: column}} >= ${start} AND ${{raw: column}} < ${end}`})
    // coinbase, and coinstake of proof-of-stake blocks
    let isReward = {raw: sql`(tx.index_in_block = 0 OR (tx.index_in_block = 1 AND tx.block_height > ${lastPoW}))`}
    let [blocks, outputs, inputs, receipts, created, active, transfers, txs] = await serialQueries([
      () => query(sql`
        SELECT
          FLOOR(header.timestamp / ${DAY}) AS day, COUNT(*) AS blocks, SUM(block.size) AS size,
          SUM(block.contract_transactions_count) AS contractTransactions,
          SUM(GREATEST(CAST(header.timestamp AS SIGNED) - CAST(prev.timestamp AS SIGNED), 0)) AS intervalSum,
          SUM(prev.height IS NOT NULL) AS intervals,
          AVG((65535 / (header.bits & 0xffffff)) * POW(256, 29 - CAST(header.bits >> 24 AS SIGNED))) AS difficulty,
          SUM(header.height > ${lastPoW}) AS stakedBlocks, COUNT(DISTINCT IF(header.height > ${lastPoW}, block.miner_id, NULL)) AS stakers
        FROM header
        INNER JOIN block ON block.height = header.height
        LEFT JOIN header prev ON prev.height = IF(header.height > 0, header.height - 1, NULL)
        WHERE header.height BETWEEN ${low} AND ${high} AND ${inDay('header.timestamp')}
        GROUP BY day
      `),
      () => query(sql`
        SELECT
          FLOOR(header.timestamp / ${DAY}) AS day, SUM(output.value) AS total,
          SUM(IF(${isReward} AND refund.refund_id IS NULL, output.value, 0)) AS reward,
          SUM(IF(refund.refund_id IS NULL, 0, output.value)) AS refunds
        FROM transaction_output output
        INNER JOIN transaction tx ON tx._id = output.transaction_id
        INNER JOIN header ON header.height = output.block_height
        LEFT JOIN gas_refund refund ON refund.refund_id = output.transaction_id AND refund.refund_index = output.output_index
        WHERE output.block_height BETWEEN ${low} AND ${high} AND ${inDay('header.timestamp')}
        GROUP BY day
      `),
      () => query(sql`
        SELECT
          FLOOR(header.timestamp / ${DAY}) AS day, SUM(input.value) AS total,
          SUM(IF(${isReward}, input.value, 0)) AS reward
        FROM transaction_input input
        INNER JOIN transaction tx ON tx._id = input.transaction_id
        INNER JOIN header ON header.height = input.block_height
        WHERE input.block_height BETWEEN ${low} AND ${high} AND ${inDay('header.timestamp')}
        GROUP BY day
      `),
      () => query(sql`
        SELECT
          FLOOR(header.timestamp / ${DAY}) AS day, COUNT(*) AS calls,
          SUM(receipt.excepted != 'None') AS failed, SUM(receipt.gas_used) AS gasUsed
        FROM evm_receipt receipt
        INNER JOIN header ON header.height = receipt.block_height
        WHERE receipt.block_height BETWEEN ${low} AND ${high} AND ${inDay('header.timestamp')}
        GROUP BY day
      `),
      () => query(sql`
        SELECT
          FLOOR(header.timestamp / ${DAY}) AS day,
          COUNT(DISTINCT IF(address.type < ${Address.parseType('contract')}, address._id, NULL)) AS addresses,
          COUNT(DISTINCT IF(address.type >= ${Address.parseType('contract')}, address.data, NULL)) AS contracts,
          COUNT(DISTINCT IF(contract.type = 'wrc20', contract.address, NULL)) AS wrc20,
          COUNT(DISTINCT IF(contract.type = 'wrc721', contract.address, NULL)) AS wrc721
        FROM address
        INNER JOIN header ON header.height = address.create_height
        LEFT JOIN contract ON address.type >= ${Address.parseType('contract')} AND contract.address = address.data
        WHERE address.create_height BETWEEN ${low} AND ${high} AND ${inDay('header.timestamp')}
        GROUP BY day
      `),
      () => query(sql`
        SELECT FLOOR(header.timestamp / ${DAY}) AS day, COUNT(DISTINCT list.address_id) AS addresses
        FROM (
          SELECT block_height, address_id FROM transaction_output
          WHERE block_height BETWEEN ${low} AND ${high} AND address_id > 0
          UNION
          SELECT block_height, address_id FROM transaction_input
          WHERE block_height BETWEEN ${low} AND ${high} AND address_id > 0
        ) list
        INNER JOIN header ON header.height = list.block_height
        WHERE ${inDay('header.timestamp')}
        GROUP BY day
      `),
      () => query(sql`
        SELECT
          FLOOR(header.timestamp / ${DAY}) AS day,
          SUM(contract.type = 'wrc20' AND log.topic3 IS NOT NULL AND log.topic4 IS NULL) AS wrc20,
          SUM(contract.type = 'wrc721' AND log.topic4 IS NOT NULL) AS wrc721
        FROM evm_receipt_log log
        INNER JOIN contract ON contract.address = log.address
        INNER JOIN header ON header.height = log.block_height
        WHERE log.block_height BETWEEN ${low} AND ${high} AND log.topic1 = ${TRANSFER_TOPIC}
          AND ${inDay('header.timestamp')}
        GROUP BY day
      `),
      // every transaction, coinbase and coinstake included
      () => query(sql`
        SELECT FLOOR(header.timestamp / ${DAY}) AS day, COUNT(*) AS transactions
        FROM transaction tx
        INNER JOIN header ON header.height = tx.block_height
        WHERE tx.block_height BETWEEN ${low} AND ${high} AND ${inDay('header.timestamp')}
        GROUP BY day
      `)
    ])
    let byDay = list => new Map(list.map(row => [Number(row.day), row]))
    let [outputMap, inputMap, receiptMap, createdMap, activeMap, transferMap, txMap] = [
      outputs, inputs, receipts, created, active, transfers, txs
    ].map(byDay)
    for (let row of blocks) {
      let day = Number(row.day)
      let output = outputMap.get(day) || {total: 0, reward: 0, refunds: 0}
      let input = inputMap.get(day) || {total: 0, reward: 0}
      let receipt = receiptMap.get(day) || {}
      let creation = createdMap.get(day) || {}
      let transfer = transferMap.get(day) || {}
      // new coins: outputs - inputs over every transaction of the day
      let minted = BigInt(output.total || 0) - BigInt(input.total || 0)
      // paid to stakers by coinbase/coinstake, gas refunds excluded
      let rewards = BigInt(output.reward || 0) - BigInt(input.reward || 0)
      result.set(day, {
        blocks: Number(row.blocks),
        size: Number(row.size),
        transactions: Number((txMap.get(day) || {}).transactions || 0),
        contractTransactions: Number(row.contractTransactions),
        intervalSum: Number(row.intervalSum),
        intervals: Number(row.intervals),
        difficulty: Number(row.difficulty) || 0,
        stakedBlocks: Number(row.stakedBlocks),
        stakers: Number(row.stakers),
        minted: minted.toString(),
        rewards: rewards.toString(),
        fees: (rewards - minted).toString(),
        gasRefunds: BigInt(output.refunds || 0).toString(),
        contractCalls: Number(receipt.calls || 0),
        failedContractCalls: Number(receipt.failed || 0),
        gasUsed: Number(receipt.gasUsed || 0),
        newAddresses: Number(creation.addresses || 0),
        newContracts: Number(creation.contracts || 0),
        newWrc20: Number(creation.wrc20 || 0),
        newWrc721: Number(creation.wrc721 || 0),
        activeAddresses: Number((activeMap.get(day) || {}).addresses || 0),
        wrc20Transfers: Number(transfer.wrc20 || 0),
        wrc721Transfers: Number(transfer.wrc721 || 0)
      })
    }
    return result
  }

  // The indexer's statistics_daily rows, oldest first, in the field names of
  // the incremental store (plus averageBlockTime, averageSize, supply,
  // tokenTransfers, feePayingTransactions); null when the table is missing or
  // empty. transactions exclude coinbase/coinstake/condensing transactions.
  async getIndexedDays() {
    if (!await this.ctx.service.schema.has('statistics_daily')) {
      return null
    }
    const db = this.ctx.model
    let rows = await db.query(`
      SELECT
        timestamp, blocks, pos_blocks AS posBlocks, transactions, contract_transactions AS contractTransactions,
        avg_block_time AS averageBlockTime, avg_block_size AS averageSize, total_block_size AS size,
        fees, gas_used AS gasUsed, new_addresses AS newAddresses, active_addresses AS activeAddresses,
        new_contracts AS newContracts, token_transfers AS tokenTransfers, minted, supply, stakers, reward
      FROM statistics_daily ORDER BY date ASC
    `, {type: db.QueryTypes.SELECT})
    if (rows.length === 0) {
      return null
    }
    return rows.map(row => ({
      timestamp: Number(row.timestamp),
      blocks: Number(row.blocks),
      size: Number(row.size),
      averageSize: Number(row.averageSize),
      transactions: Number(row.transactions),
      feePayingTransactions: Number(row.transactions),
      contractTransactions: Number(row.contractTransactions),
      averageBlockTime: Number(row.averageBlockTime),
      stakedBlocks: Number(row.posBlocks),
      stakers: Number(row.stakers),
      minted: BigInt(row.minted).toString(),
      supply: BigInt(row.supply).toString(),
      rewards: BigInt(row.reward).toString(),
      fees: BigInt(row.fees).toString(),
      gasUsed: Number(row.gasUsed),
      newAddresses: Number(row.newAddresses),
      activeAddresses: Number(row.activeAddresses),
      newContracts: Number(row.newContracts),
      tokenTransfers: Number(row.tokenTransfers)
    }))
  }

  // Daily metrics oldest first: statistics_daily where available, with the
  // metrics it does not have (difficulty, gas refunds, contract call counts,
  // new WRC20/WRC721 tokens, WRC20/WRC721 transfer split) from the
  // incremental store. Without statistics_daily, the incremental store alone.
  // Shared only for read-only statistics calculations with no request-specific
  // parameters or transaction; discard the promise on success or failure.
  singleFlight(key, work) {
    if (this.ctx.state?.transaction) return Promise.resolve().then(work)
    const pending = this.app.explorerStatisticsPending || (this.app.explorerStatisticsPending = new Map())
    if (pending.has(key)) return pending.get(key)
    const promise = Promise.resolve().then(work).finally(() => {
      if (pending.get(key) === promise) pending.delete(key)
    })
    pending.set(key, promise)
    return promise
  }

  async getDays() {
    return this.singleFlight('days', () => this.computeDaysView())
  }

  async computeDaysView() {
    let [stored, indexed] = await Promise.all([this.getDailyStatistics(), this.getIndexedDays()])
    let normalized = stored.map(day => ({
      ...day,
      averageBlockTime: day.intervals ? day.intervalSum / day.intervals : 0,
      averageSize: day.blocks ? day.size / day.blocks : 0,
      feePayingTransactions: Math.max(day.transactions - day.blocks, 0),
      tokenTransfers: (day.wrc20Transfers || 0) + (day.wrc721Transfers || 0)
    }))
    if (!indexed) {
      return normalized
    }
    let byTimestamp = new Map(normalized.map(day => [day.timestamp, day]))
    let missing = indexed.filter(day => !byTimestamp.has(day.timestamp))
    let extras = await this.getIndexedExtras(missing)
    return indexed.map(day => ({...byTimestamp.get(day.timestamp) || extras.get(day.timestamp) || {}, ...day}))
  }

  // For days the incremental store has not computed yet (its first backfill,
  // or a database it cannot follow): WRC20/WRC721 transfer split, new
  // WRC20/WRC721 contracts, contract calls and average difficulty, each read
  // through a height-range index per day. Cached for 2 minutes.
  async getIndexedExtras(days) {
    let result = new Map()
    if (days.length === 0) {
      return result
    }
    const key = `${this.app.name}:daily-extras`
    let cached = JSON.parse(await this.app.redis.get(key) || 'null')
    let timestamps = days.map(day => day.timestamp)
    if (cached && timestamps.every(timestamp => timestamp in cached)) {
      for (let timestamp of timestamps) result.set(timestamp, cached[timestamp])
      return result
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const {schema} = this.ctx.service
    const query = text => db.query(text, {type: db.QueryTypes.SELECT})
    let [transfers, contracts, receipts, headers] = await Promise.all([
      (await schema.has('token_transfer')) ? query(sql`
        SELECT d.timestamp AS timestamp, SUM(t.standard = 'wrc20') AS wrc20, SUM(t.standard = 'wrc721') AS wrc721
        FROM statistics_daily d
        INNER JOIN token_transfer t ON t.block_height BETWEEN d.first_height AND d.last_height
        WHERE d.timestamp IN ${timestamps}
        GROUP BY d.timestamp
      `) : [],
      (await schema.has('contract', 'create_height')) ? query(sql`
        SELECT d.timestamp AS timestamp, SUM(c.type = 'wrc20') AS wrc20, SUM(c.type = 'wrc721') AS wrc721
        FROM statistics_daily d
        INNER JOIN contract c ON c.create_height BETWEEN d.first_height AND d.last_height
        WHERE d.timestamp IN ${timestamps}
        GROUP BY d.timestamp
      `) : [],
      query(sql`
        SELECT d.timestamp AS timestamp, COUNT(*) AS calls, SUM(r.excepted != 'None') AS failed
        FROM statistics_daily d
        INNER JOIN evm_receipt r ON r.block_height BETWEEN d.first_height AND d.last_height
        WHERE d.timestamp IN ${timestamps}
        GROUP BY d.timestamp
      `),
      query(sql`
        SELECT d.timestamp AS timestamp,
          AVG((65535 / (h.bits & 0xffffff)) * POW(256, 29 - CAST(h.bits >> 24 AS SIGNED))) AS difficulty
        FROM statistics_daily d
        INNER JOIN header h ON h.height BETWEEN d.first_height AND d.last_height
        WHERE d.timestamp IN ${timestamps}
        GROUP BY d.timestamp
      `)
    ])
    const byDay = list => new Map(list.map(row => [Number(row.timestamp), row]))
    let [transferMap, contractMap, receiptMap, headerMap] = [transfers, contracts, receipts, headers].map(byDay)
    let store = cached || {}
    for (let timestamp of timestamps) {
      let transfer = transferMap.get(timestamp) || {}
      let contract = contractMap.get(timestamp) || {}
      let receipt = receiptMap.get(timestamp) || {}
      let value = {
        wrc20Transfers: Number(transfer.wrc20 || 0),
        wrc721Transfers: Number(transfer.wrc721 || 0),
        newWrc20: Number(contract.wrc20 || 0),
        newWrc721: Number(contract.wrc721 || 0),
        contractCalls: Number(receipt.calls || 0),
        failedContractCalls: Number(receipt.failed || 0),
        difficulty: Number((headerMap.get(timestamp) || {}).difficulty) || 0
      }
      store[timestamp] = value
      result.set(timestamp, value)
    }
    await this.app.redis.set(key, JSON.stringify(store), 'EX', 120)
    return result
  }

  // [{timestamp, ...metrics}] oldest first
  async getDailyStatistics() {
    let hash = await this.app.redis.hgetall(this.dailyKey) || {}
    let days = new Map()
    for (let [field, value] of Object.entries(hash)) {
      if (/^\d+$/.test(field)) days.set(Number(field), JSON.parse(value))
    }
    for (let [day, value] of JSON.parse(hash.recent || '[]')) days.set(day, value)
    return [...days.entries()].sort((x, y) => x[0] - y[0]).map(([day, value]) => ({timestamp: day * DAY, ...value}))
  }

  // ---- Chain totals ----

  // Running totals over blocks up to tip - TOTALS_CONFIRMATIONS, extended
  // incrementally; the last blocks are added live.
  async getTotals() {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const {Address} = db
    const key = `${this.app.name}:chain-totals`
    let tip = this.app.blockchainInfo.tip.height
    let stored = JSON.parse(await this.app.redis.get(key) || 'null')
      || {height: -1, transactions: 0, contractTransactions: 0, addresses: 0}
    let count = async (from, to) => {
      let [[transactions], [blocks], [addresses]] = await Promise.all([
        db.query(sql`
          SELECT COUNT(*) AS count FROM transaction WHERE block_height BETWEEN ${from} AND ${to}
        `, {type: db.QueryTypes.SELECT}),
        db.query(sql`
          SELECT SUM(contract_transactions_count) AS contractTransactions
          FROM block WHERE height BETWEEN ${from} AND ${to}
        `, {type: db.QueryTypes.SELECT}),
        db.query(sql`
          SELECT COUNT(*) AS count FROM address
          WHERE create_height BETWEEN ${from} AND ${to} AND type < ${Address.parseType('contract')}
        `, {type: db.QueryTypes.SELECT})
      ])
      return {
        transactions: Number(transactions.count || 0),
        contractTransactions: Number(blocks.contractTransactions || 0),
        addresses: Number(addresses.count || 0)
      }
    }
    let settled = tip - TOTALS_CONFIRMATIONS
    if (stored.height > tip) {
      // reorg deeper than the margin, or a different chain: start over
      stored = {height: -1, transactions: 0, contractTransactions: 0, addresses: 0}
    }
    if (settled > stored.height) {
      let added = await count(stored.height + 1, settled)
      stored = {
        height: settled,
        transactions: stored.transactions + added.transactions,
        contractTransactions: stored.contractTransactions + added.contractTransactions,
        addresses: stored.addresses + added.addresses
      }
      await this.app.redis.set(key, JSON.stringify(stored))
    }
    let live = await count(stored.height + 1, tip)
    return {
      transactions: stored.transactions + live.transactions,
      contractTransactions: stored.contractTransactions + live.contractTransactions,
      addresses: stored.addresses + live.addresses
    }
  }

  // Staker income of one block: coinbase + coinstake outputs minus their
  // inputs, gas refunds excluded; and the coins it created.
  async getBlockReward(height) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let lastPoW = Number.isFinite(this.app.chain.lastPoWBlockHeight) ? this.app.chain.lastPoWBlockHeight : -1
    let isReward = {raw: sql`(tx.index_in_block = 0 OR (tx.index_in_block = 1 AND tx.block_height > ${lastPoW}))`}
    let [[output], [input]] = await Promise.all([
      db.query(sql`
        SELECT SUM(output.value) AS total, SUM(IF(${isReward} AND refund.refund_id IS NULL, output.value, 0)) AS reward
        FROM transaction_output output
        INNER JOIN transaction tx ON tx._id = output.transaction_id
        LEFT JOIN gas_refund refund ON refund.refund_id = output.transaction_id AND refund.refund_index = output.output_index
        WHERE output.block_height = ${height}
      `, {type: db.QueryTypes.SELECT}),
      db.query(sql`
        SELECT SUM(input.value) AS total, SUM(IF(${isReward}, input.value, 0)) AS reward
        FROM transaction_input input
        INNER JOIN transaction tx ON tx._id = input.transaction_id
        WHERE input.block_height = ${height}
      `, {type: db.QueryTypes.SELECT})
    ])
    let reward = BigInt(output.reward || 0) - BigInt(input.reward || 0)
    let minted = BigInt(output.total || 0) - BigInt(input.total || 0)
    return {height, reward: reward.toString(), subsidy: minted.toString(), fees: (reward - minted).toString()}
  }

  async getSummary() {
    return this.singleFlight('summary', () => this.computeSummary())
  }

  async computeSummary() {
    const key = `${this.app.name}:stats-summary`
    let cached = await this.app.redis.get(key)
    if (cached) {
      return JSON.parse(cached)
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const {Header} = db
    let tip = this.app.blockchainInfo.tip.height
    const one = async text => (await db.query(text, {type: db.QueryTypes.SELECT}))[0]
    let tipHeader = await Header.findOne({where: {height: tip}, attributes: ['timestamp']})
    let sample = Math.min(tip, 100)
    let [totals, contracts, wrc20, wrc721, verified, previous, lastDay, reward] = await Promise.all([
      this.getTotals(),
      one(sql`SELECT COUNT(*) AS count FROM contract`),
      one(sql`SELECT COUNT(*) AS count FROM wrc20`),
      one(sql`SELECT COUNT(*) AS count FROM wrc721`),
      one(sql`SELECT COUNT(*) AS count FROM verified_contract`),
      one(sql`SELECT timestamp FROM header WHERE height = ${tip - sample}`),
      one(sql`
        SELECT COUNT(*) AS blocks, MIN(height) AS low FROM header
        WHERE timestamp > ${tipHeader.timestamp - DAY}
      `),
      this.getBlockReward(tip)
    ])
    let result = {
      height: tip,
      timestamp: tipHeader.timestamp,
      transactions: totals.transactions,
      contractTransactions: totals.contractTransactions,
      addresses: totals.addresses,
      contracts: Number(contracts.count),
      wrc20Tokens: Number(wrc20.count),
      wrc721Tokens: Number(wrc721.count),
      verifiedContracts: Number(verified.count),
      // seconds, over the last `averageBlockTimeBlocks` blocks
      averageBlockTime: sample > 0 ? (tipHeader.timestamp - previous.timestamp) / sample : null,
      averageBlockTimeBlocks: sample,
      blocks24h: Number(lastDay.blocks),
      transactions24h: lastDay.low == null ? 0 : Number((await one(sql`
        SELECT COUNT(*) AS count FROM transaction WHERE block_height BETWEEN ${lastDay.low} AND ${tip}
      `)).count),
      latestReward: reward
    }
    await this.app.redis.set(key, JSON.stringify(result), 'EX', 30)
    return result
  }

  // Blocks per day, average block time and average difficulty (Bitcoin-style
  // GetDifficulty from nBits, the same number the node reports).
  // Unbounded scan: superseded by the incremental daily statistics.
  async getDailyBlocks() {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let result = await db.query(sql`
      SELECT
        FLOOR(header.timestamp / 86400) AS date,
        COUNT(*) AS blocks,
        SUM(GREATEST(CAST(header.timestamp AS SIGNED) - CAST(prev_header.timestamp AS SIGNED), 0)) AS intervalSum,
        AVG((65535 / (header.bits & 0xffffff)) * POW(256, 29 - (header.bits >> 24))) AS difficulty,
        SUM(block.size) AS size
      FROM header
      INNER JOIN header prev_header ON prev_header.height + 1 = header.height
      INNER JOIN block ON block.height = header.height
      GROUP BY date
      ORDER BY date ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return result.map(({date, blocks, intervalSum, difficulty, size}) => ({
      timestamp: date * 86400,
      blocks,
      averageBlockTime: blocks ? Number(intervalSum) / blocks : 0,
      difficulty: Number(difficulty),
      size: Number(size)
    }))
  }

  // Coins created per day (the sum of all balance changes: rewards add coins,
  // fees only move between addresses or are destroyed) and the total supply.
  async getDailySupply() {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let result = await db.query(sql`
      SELECT FLOOR(header.timestamp / 86400) AS date, SUM(balance_change.value) AS minted
      FROM balance_change
      INNER JOIN header ON header.height = balance_change.block_height
      GROUP BY date
      ORDER BY date ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let supply = 0n
    return result.map(({date, minted}) => {
      supply += BigInt(minted)
      return {timestamp: date * 86400, minted: BigInt(minted).toString(), supply: supply.toString()}
    })
  }

  // Distinct addresses that produced a proof-of-stake block each day.
  async getDailyStakers() {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let lastPoW = this.app.chain.lastPoWBlockHeight
    if (!Number.isFinite(lastPoW)) return []
    let result = await db.query(sql`
      SELECT FLOOR(header.timestamp / 86400) AS date, COUNT(DISTINCT block.miner_id) AS stakers, COUNT(*) AS blocks
      FROM block
      INNER JOIN header ON header.height = block.height
      WHERE block.height > ${lastPoW}
      GROUP BY date
      ORDER BY date ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return result.map(({date, stakers, blocks}) => ({timestamp: date * 86400, stakers, blocks}))
  }

  // Contract executions, failures and gas per day, plus contracts created.
  async getDailyContracts() {
    const db = this.ctx.model
    const {Address} = db
    const {sql} = this.ctx.helper
    let calls = await db.query(sql`
      SELECT
        FLOOR(header.timestamp / 86400) AS date,
        COUNT(*) AS calls,
        SUM(evm_receipt.excepted != 'None') AS failed,
        SUM(evm_receipt.gas_used) AS gasUsed
      FROM evm_receipt
      INNER JOIN header ON header.height = evm_receipt.block_height
      GROUP BY date
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let created = await db.query(sql`
      SELECT FLOOR(header.timestamp / 86400) AS date, COUNT(*) AS created
      FROM address
      INNER JOIN header ON header.height = address.create_height
      WHERE address.type >= ${Address.parseType('contract')}
      GROUP BY date
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let days = new Map()
    let day = date => {
      if (!days.has(date)) days.set(date, {timestamp: date * 86400, calls: 0, failed: 0, gasUsed: 0, created: 0})
      return days.get(date)
    }
    for (let {date, calls: count, failed, gasUsed} of calls) {
      Object.assign(day(date), {calls: count, failed: Number(failed), gasUsed: Number(gasUsed)})
    }
    for (let {date, created: count} of created) day(date).created = count
    return [...days.values()].sort((a, b) => a.timestamp - b.timestamp)
  }

  // Delegations added/removed per day on the offline staking (cold staking)
  // contract, with the running count of active delegations.
  async getDailyDelegations() {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const delegations = Buffer.from('0000000000000000000000000000000000000086', 'hex')
    const added = Buffer.from('a23803f3b2b56e71f2921c22b23c32ef596a439dbe03f7250e6b58a30eb910b5', 'hex')
    const removed = Buffer.from('7fe28d2d0b16cf95b5ea93f4305f89133b3892543e616381a1336fc1e7a01fa0', 'hex')
    let result = await db.query(sql`
      SELECT
        FLOOR(header.timestamp / 86400) AS date,
        SUM(evm_receipt_log.topic1 = ${added}) AS added,
        SUM(evm_receipt_log.topic1 = ${removed}) AS removed
      FROM evm_receipt_log
      INNER JOIN header ON header.height = evm_receipt_log.block_height
      WHERE evm_receipt_log.address = ${delegations}
      GROUP BY date
      ORDER BY date ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let active = 0
    return result.map(({date, added, removed}) => {
      active += Number(added) - Number(removed)
      return {timestamp: date * 86400, added: Number(added), removed: Number(removed), active}
    })
  }

  // How balances are spread: addresses and coins per balance bracket (in coins).
  async getBalanceDistribution() {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const brackets = [0, 1, 10, 100, 1000, 10000, 100000, 1000000]
    let result = await db.query(sql`
      SELECT
        CASE
          WHEN balance < 100000000 THEN 0
          WHEN balance < 1000000000 THEN 1
          WHEN balance < 10000000000 THEN 2
          WHEN balance < 100000000000 THEN 3
          WHEN balance < 1000000000000 THEN 4
          WHEN balance < 10000000000000 THEN 5
          WHEN balance < 100000000000000 THEN 6
          ELSE 7
        END AS bracket,
        COUNT(*) AS addresses,
        SUM(balance) AS balance
      FROM rich_list
      WHERE balance > 0
      GROUP BY bracket
      ORDER BY bracket ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let byBracket = new Map(result.map(row => [Number(row.bracket), row]))
    return brackets.map((from, index) => {
      let row = byBracket.get(index)
      return {
        from,
        to: brackets[index + 1] ?? null,
        addresses: row ? row.addresses : 0,
        balance: row ? BigInt(row.balance).toString() : '0'
      }
    })
  }
}

module.exports = StatisticsService
