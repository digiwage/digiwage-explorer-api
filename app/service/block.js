/* global AbortSignal: readonly */
const {Service} = require('egg')
const aggregate = require('../lib/canonical-aggregate')

class BlockService extends Service {
  async getBlock(arg) {
    const {Header, Address, Block, Transaction} = this.ctx.model
    let filter
    if (Number.isInteger(arg)) {
      filter = {height: arg}
    } else if (Buffer.isBuffer(arg)) {
      filter = {hash: arg}
    } else {
      return null
    }
    let result = await Header.findOne({
      where: filter,
      include: [{
        model: Block,
        as: 'block',
        required: true,
        attributes: ['size', 'weight'],
        include: [{
          model: Address,
          as: 'miner',
          attributes: ['string']
        }]
      }],
      transaction: this.ctx.state.transaction
    })
    if (!result) {
      return null
    }
    let economics = (await this.getBlockEconomics(result.height, result.height)).get(result.height) || null
    let [prevHeader, nextHeader, transactions, [reward]] = await Promise.all([
      Header.findOne({
        where: {height: result.height - 1},
        attributes: ['timestamp'],
        transaction: this.ctx.state.transaction
      }),
      Header.findOne({
        where: {height: result.height + 1},
        attributes: ['hash'],
        transaction: this.ctx.state.transaction
      }),
      Transaction.findAll({
        where: {blockHeight: result.height},
        attributes: ['id'],
        order: [['indexInBlock', 'ASC']],
        transaction: this.ctx.state.transaction
      }),
      economics ? [economics.reward] : this.getBlockRewards(result.height)
    ])
    return {
      hash: result.hash,
      height: result.height,
      version: result.version,
      prevHash: result.prevHash,
      nextHash: nextHeader && nextHeader.hash,
      merkleRoot: result.merkleRoot,
      timestamp: result.timestamp,
      bits: result.bits,
      nonce: result.nonce,
      hashStateRoot: result.hashStateRoot,
      hashUTXORoot: result.hashUTXORoot,
      stakePrevTxId: result.stakePrevTxId,
      stakeOutputIndex: result.stakeOutputIndex,
      signature: result.signature,
      chainwork: result.chainwork,
      proofOfStake: result.isProofOfStake(),
      interval: result.height > 0 ? result.timestamp - prevHeader.timestamp : null,
      size: result.block.size,
      weight: result.block.weight,
      transactions: transactions.map(tx => tx.id),
      miner: result.block.miner.string,
      difficulty: result.difficulty,
      reward,
      economics,
      confirmations: this.app.blockchainInfo.tip.height - result.height + 1
    }
  }

  // Per-block economics kept by the indexer's statistics service, for the
  // blocks it has processed: Map height -> {fees, reward, minted, gasUsed,
  // stakeWeight} (BigInt). fees are net of gas refunds; minted = reward - fees.
  async getBlockEconomics(low, high) {
    const {schema} = this.ctx.service
    let result = new Map()
    if (!await schema.has('block', 'stake_weight')) {
      return result
    }
    high = Math.min(high, await schema.processedHeight())
    if (high < low) {
      return result
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let rows = await db.query(sql`
      SELECT height, fees, reward, minted, gas_used AS gasUsed, stake_weight AS stakeWeight FROM block
      WHERE height BETWEEN ${low} AND ${high}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    for (let row of rows) {
      result.set(row.height, {
        fees: BigInt(row.fees),
        reward: BigInt(row.reward),
        minted: BigInt(row.minted),
        gasUsed: BigInt(row.gasUsed),
        stakeWeight: BigInt(row.stakeWeight)
      })
    }
    return result
  }

  // Blocks the indexer disconnected in a reorg, newest first
  async getForkedBlocks() {
    const {schema} = this.ctx.service
    if (!await schema.has('forked_block')) {
      return {totalCount: 0, blocks: []}
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let [[{totalCount}], rows] = await Promise.all([
      db.query('SELECT COUNT(*) AS totalCount FROM forked_block', {type: db.QueryTypes.SELECT}),
      db.query(sql`
        SELECT
          list.hash AS hash, list.height AS height, list.timestamp AS timestamp, list.size AS size, list.weight AS weight,
          list.transactions_count AS transactionCount, list.contract_transactions_count AS contractTransactionCount,
          list.reward AS reward, list.detected_at AS detectedAt, address.string AS miner, header.hash AS canonicalHash
        FROM (
          SELECT * FROM forked_block ORDER BY height DESC, detected_at DESC, hash ASC LIMIT ${offset}, ${limit}
        ) list
        LEFT JOIN address ON address._id = list.miner_id
        LEFT JOIN header ON header.height = list.height
        ORDER BY list.height DESC, list.detected_at DESC, list.hash ASC
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    ])
    return {
      totalCount: Number(totalCount),
      blocks: rows.map(row => ({
        hash: row.hash.toString('hex'),
        height: row.height,
        timestamp: row.timestamp,
        size: row.size,
        weight: row.weight,
        transactionCount: row.transactionCount,
        contractTransactionCount: row.contractTransactionCount,
        miner: row.miner || null,
        reward: BigInt(row.reward).toString(),
        detectedAt: row.detectedAt,
        canonicalHash: row.canonicalHash ? row.canonicalHash.toString('hex') : null
      }))
    }
  }

  async getRawBlock(arg) {
    if (this.app.config.rawBlockFromCore !== true) return this.getIndexedRawBlock(arg)
    return this.getCoreRawBlock(arg)
  }

  async getIndexedRawBlock(arg) {
    const {Header, Transaction} = this.ctx.model
    const {Header: RawHeader, Block: RawBlock} = this.app.chainlib.lib
    let filter
    if (Number.isInteger(arg)) {
      filter = {height: arg}
    } else if (Buffer.isBuffer(arg)) {
      filter = {hash: arg}
    } else {
      return null
    }
    let block = await Header.findOne({where: filter, transaction: this.ctx.state.transaction})
    if (!block) {
      return null
    }
    let transactionIds = (await Transaction.findAll({
      where: {blockHeight: block.height},
      attributes: ['id'],
      order: [['indexInBlock', 'ASC']],
      transaction: this.ctx.state.transaction
    })).map(tx => tx.id)
    let transactions = await Promise.all(transactionIds.map(id => this.ctx.service.transaction.getRawTransaction(id)))
    return new RawBlock({
      header: new RawHeader({
        version: block.version,
        prevHash: block.prevHash,
        merkleRoot: block.merkleRoot,
        timestamp: block.timestamp,
        bits: block.bits,
        nonce: block.nonce,
        hashStateRoot: block.hashStateRoot,
        hashUTXORoot: block.hashUTXORoot,
        stakePrevTxId: block.stakePrevTxId,
        stakeOutputIndex: block.stakeOutputIndex,
        signature: block.signature
      }),
      transactions
    })
  }

  async getCoreRawBlock(arg) {
    const {Header} = this.ctx.model
    let filter = null
    if (Number.isInteger(arg) && arg >= 0) {
      filter = {height: arg}
    } else if (Buffer.isBuffer(arg) && arg.length === 32) {
      filter = {hash: arg}
    }
    if (!filter) return null
    const block = await Header.findOne({where: filter, attributes: ['height', 'hash'], transaction: this.ctx.state.transaction})
    if (!block) return null
    const hash = block.hash.toString('hex')
    const height = block.height
    this.ctx.assert(/^[a-f0-9]{64}$/.test(hash) && Number.isSafeInteger(height) && height >= 0, 503, 'Invalid indexed block anchor')
    this.ctx.assert(height <= this.app.blockchainInfo.tip.height, 404)
    const client = new this.app.chainlib.rpc(this.app.config.indexer.rpc)
    // The existing transport supports request options, including AbortSignal.
    // Only fixed read-only methods and indexed canonical block identifiers are used.
    client.httpOptions = {signal: AbortSignal.timeout(10000)}
    const read = (method, params, id) => client.rpc({jsonrpc: '2.0', method, params, id})
    let before, hex, after
    try {
      before = await read('getblockhash', [height], 1)
      if (before === hash) {
        hex = await read('getblock', [hash, 0], 2)
        after = await read('getblockhash', [height], 3)
      }
    } catch (_) {
      this.ctx.throw(503, 'Canonical raw block unavailable')
    }
    this.ctx.assert(before === hash && after === hash, 503, 'Canonical block anchor changed')
    this.ctx.assert(typeof hex === 'string' && hex.length > 0 && hex.length <= 8 * 1024 * 1024 && hex.length % 2 === 0 && /^[0-9a-f]+$/i.test(hex), 503, 'Invalid Core block serialization')
    return Buffer.from(hex, 'hex')
  }

  async listBlocks(dateFilter) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const tipHeight = this.app.blockchainInfo.tip.height
    let dateFilterString = ''
    if (dateFilter) {
      dateFilterString = sql`AND timestamp BETWEEN ${dateFilter.min} AND ${dateFilter.max - 1}`
    }
    let totalCount = dateFilter ? null : await aggregate.headerCount(this.ctx, tipHeight)
    if (totalCount == null) {
      [{totalCount}] = await db.query(sql`
        SELECT COUNT(*) AS totalCount FROM header WHERE height <= ${tipHeight} ${{raw: dateFilterString}}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    }
    let blocks
    if (this.ctx.state.pagination) {
      let {limit, offset} = this.ctx.state.pagination
      blocks = await db.query(sql`
        SELECT
          header.hash AS hash, l.height AS height, header.timestamp AS timestamp,
          block.size AS size, address.string AS miner
        FROM (
          SELECT height FROM header
          WHERE height <= ${tipHeight} ${{raw: dateFilterString}}
          ORDER BY height DESC
          LIMIT ${offset}, ${limit}
        ) l, header, block, address
        WHERE l.height = header.height AND l.height = block.height AND address._id = block.miner_id
        ORDER BY l.height ASC
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    } else {
      blocks = await db.query(sql`
        SELECT
          header.hash AS hash, l.height AS height, header.timestamp AS timestamp,
          block.size AS size, address.string AS miner
        FROM (
          SELECT height FROM header
          WHERE height <= ${tipHeight} ${{raw: dateFilterString}}
          ORDER BY height DESC
        ) l, header, block, address
        WHERE l.height = header.height AND l.height = block.height AND address._id = block.miner_id
        ORDER BY l.height ASC
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    }
    if (blocks.length === 0) {
      return {totalCount, blocks: []}
    } else {
      return {totalCount, blocks: await this.getBlockSummary(blocks)}
    }
  }

  async getRecentBlocks(count) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let blocks = await db.query(sql`
      SELECT
        l.hash AS hash, l.height AS height, header.timestamp AS timestamp,
        l.size AS size, address.string AS miner
      FROM (
        SELECT hash, height, size, miner_id FROM block
        ORDER BY height DESC
        LIMIT ${count}
      ) l, header, address WHERE l.height = header.height AND l.miner_id = address._id
      ORDER BY l.height DESC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    if (blocks.length === 0) {
      return []
    }
    blocks.reverse()
    return await this.getBlockSummary(blocks)
  }

  async getBlockRewards(startHeight, endHeight = startHeight + 1) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let rewards = await db.query(sql`
      SELECT SUM(value) AS value FROM (
        SELECT tx.block_height AS height, output.value AS value FROM header, transaction tx, transaction_output output
        WHERE
          tx.block_height BETWEEN ${startHeight} AND ${endHeight - 1}
          AND header.height = tx.block_height
          AND tx.index_in_block = (SELECT CASE header.stake_prev_transaction_id WHEN ${Buffer.alloc(32)} THEN 0 ELSE 1 END)
          AND output.transaction_id = tx._id
          AND NOT EXISTS (
            SELECT refund_id FROM gas_refund
            WHERE refund_id = output.transaction_id AND refund_index = output.output_index
          )
        UNION ALL
        SELECT tx.block_height AS height, -input.value AS value
        FROM header, transaction tx, transaction_input input
        WHERE
          tx.block_height BETWEEN ${startHeight} AND ${endHeight - 1}
          AND header.height = tx.block_height
          AND tx.index_in_block = (SELECT CASE header.stake_prev_transaction_id WHEN ${Buffer.alloc(32)} THEN 0 ELSE 1 END)
          AND input.transaction_id = tx._id
      ) block_reward
      GROUP BY height
      ORDER BY height ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let result = rewards.map(reward => BigInt(reward.value))
    if (startHeight[0] === 0) {
      result[0] = 0n
    }
    return result
  }

  // rewards of the blocks low..high (in order); from the indexer's block
  // economics when it covers the whole range, which then rides along as
  // result.economics
  async getBlockRewardsOrEconomics(low, high) {
    let economics = await this.getBlockEconomics(low, high)
    if (economics.size === high - low + 1) {
      let rewards = []
      for (let height = low; height <= high; ++height) {
        rewards.push(economics.get(height).reward)
      }
      rewards.economics = economics
      return rewards
    }
    let rewards = await this.getBlockRewards(low, high + 1)
    rewards.economics = economics.size ? economics : null
    return rewards
  }

  async getBlockSummary(blocks) {
    const db = this.ctx.model
    const {Header} = db
    const {sql} = this.ctx.helper
    let transactionCountMapping = new Map(
      (await db.query(sql`
        SELECT block.height AS height, MAX(transaction.index_in_block) + 1 AS transactionsCount
        FROM block
        INNER JOIN transaction ON block.height = transaction.block_height
        WHERE block.height BETWEEN ${blocks[0].height} AND ${blocks[blocks.length - 1].height}
        GROUP BY block.height
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction}))
        .map(({height, transactionsCount}) => [height, transactionsCount])
    )
    let [prevHeader, rewards] = await Promise.all([
      Header.findOne({
        where: {height: blocks[0].height - 1},
        attributes: ['timestamp'],
        transaction: this.ctx.state.transaction
      }),
      this.getBlockRewardsOrEconomics(blocks[0].height, blocks[blocks.length - 1].height)
    ])
    let economics = rewards.economics
    let result = []
    for (let i = blocks.length; --i >= 0;) {
      let block = blocks[i]
      let interval
      if (i === 0) {
        interval = prevHeader ? block.timestamp - prevHeader.timestamp : null
      } else {
        interval = block.timestamp - blocks[i - 1].timestamp
      }
      result.push({
        hash: block.hash,
        height: block.height,
        timestamp: block.timestamp,
        transactionsCount: transactionCountMapping.get(block.height),
        interval,
        size: block.size,
        miner: block.miner,
        reward: rewards[i],
        economics: economics ? economics.get(block.height) : null
      })
    }
    return result
  }

  async getBiggestMiners(lastNBlocks) {
    const fromBlock = this.app.chain.lastPoWBlockHeight >= 0xffffffff ? this.app.chain.lastPoWBlockHeight : 1
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const {Block} = db
    const {gte: $gte} = this.app.Sequelize.Op
    let fromBlockHeight = fromBlock
    if (lastNBlocks != null) {
      let tip = this.app.blockchainInfo && Number(this.app.blockchainInfo.height)
      if (!Number.isFinite(tip)) {
        tip = Number(await Block.max('height', {transaction: this.ctx.state.transaction})) || 0
      }
      fromBlockHeight = Math.max(tip - lastNBlocks + 1, fromBlock)
    }
    let {limit, offset} = this.ctx.state.pagination
    if (lastNBlocks == null) {
      const page = await aggregate.minerPage(this.ctx, fromBlockHeight, offset, limit)
      if (page != null) return page
    }
    let totalCount = await Block.count({
      where: {height: {[$gte]: fromBlockHeight}},
      distinct: true,
      col: 'minerId',
      transaction: this.ctx.state.transaction
    })
    let list = await db.query(sql`
      SELECT address.string AS address, list.blocks AS blocks, rich_list.balance AS balance FROM (
        SELECT miner_id, COUNT(*) AS blocks FROM block
        WHERE height >= ${fromBlockHeight}
        GROUP BY miner_id
        ORDER BY blocks DESC, miner_id ASC
        LIMIT ${offset}, ${limit}
      ) list
      INNER JOIN address ON address._id = list.miner_id
      LEFT JOIN rich_list ON rich_list.address_id = address._id
      ORDER BY blocks DESC, list.miner_id ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return {
      totalCount,
      list: list.map(({address, blocks, balance}) => ({address, blocks, balance: BigInt(balance || 0)}))
    }
  }

  async getBlockTransactions(height) {
    const {Transaction} = this.ctx.model
    let transactions = await Transaction.findAll({
      where: {blockHeight: height},
      attributes: ['id'],
      transaction: this.ctx.state.transaction
    })
    return transactions.map(tx => tx.id)
  }

  async getBlockAddressTransactions(height) {
    const {Address, Transaction, BalanceChange, EvmReceipt: EVMReceipt, EvmReceiptLog: EVMReceiptLog, Contract} = this.ctx.model
    const {Address: RawAddress} = this.app.chainlib.lib
    const TransferABI = this.app.chainlib.lib.Solidity.wrc20ABIs.find(abi => abi.name === 'Transfer')
    let result = []
    let balanceChanges = await BalanceChange.findAll({
      attributes: [],
      include: [
        {
          model: Transaction,
          as: 'transaction',
          required: true,
          where: {blockHeight: height},
          attributes: ['indexInBlock']
        },
        {
          model: Address,
          as: 'address',
          required: true,
          attributes: ['string']
        }
      ]
    })
    for (let {transaction, address} of balanceChanges) {
      result[transaction.indexInBlock] = result[transaction.indexInBlock] || new Set()
      result[transaction.indexInBlock].add(address.string)
    }
    let receipts = await EVMReceipt.findAll({
      where: {blockHeight: height},
      attributes: ['indexInBlock', 'senderType', 'senderData']
    })
    for (let {indexInBlock, senderType, senderData} of receipts) {
      result[indexInBlock] = result[indexInBlock] || new Set()
      result[indexInBlock].add(new RawAddress({type: senderType, data: senderData, chain: this.app.chain}).toString())
    }
    let receiptLogs = await EVMReceiptLog.findAll({
      attributes: ['topic1', 'topic2', 'topic3', 'topic4'],
      include: [
        {
          model: EVMReceipt,
          as: 'receipt',
          required: true,
          where: {blockHeight: height},
          attributes: ['indexInBlock']
        },
        {
          model: Contract,
          as: 'contract',
          required: true,
          attributes: ['addressString', 'type']
        }
      ]
    })
    for (let {topic1, topic2, topic3, topic4, receipt, contract} of receiptLogs) {
      let set = result[receipt.indexInBlock] = result[receipt.indexInBlock] || new Set()
      set.add(contract.addressString)
      if (Buffer.compare(topic1, TransferABI.id) === 0 && topic3) {
        if (contract.type === 'wrc20' && !topic4 || contract.type === 'wrc721' && topic4) {
          let sender = topic2.slice(12)
          let receiver = topic3.slice(12)
          if (Buffer.compare(sender, Buffer.alloc(20)) !== 0) {
            set.add(new RawAddress({type: Address.PAY_TO_PUBLIC_KEY_HASH, data: sender, chain: this.app.chain}).toString())
            set.add(new RawAddress({type: Address.EVM_CONTRACT, data: sender, chain: this.app.chain}).toString())
          }
          if (Buffer.compare(receiver, Buffer.alloc(20)) !== 0) {
            set.add(new RawAddress({type: Address.PAY_TO_PUBLIC_KEY_HASH, data: receiver, chain: this.app.chain}).toString())
            set.add(new RawAddress({type: Address.EVM_CONTRACT, data: receiver, chain: this.app.chain}).toString())
          }
        }
      }
    }
    return result
  }

  getBlockFilter(category = 'blockHeight') {
    const {gte: $gte, lte: $lte, between: $between} = this.app.Sequelize.Op
    let {fromBlock, toBlock} = this.ctx.state
    let blockFilter = null
    if (fromBlock != null && toBlock != null) {
      blockFilter = {[$between]: [fromBlock, toBlock]}
    } else if (fromBlock != null) {
      blockFilter = {[$gte]: fromBlock}
    } else if (toBlock != null) {
      blockFilter = {[$lte]: toBlock}
    }
    return blockFilter ? {[category]: blockFilter} : {}
  }

  getRawBlockFilter(category = 'block_height') {
    const {sql} = this.ctx.helper
    let {fromBlock, toBlock} = this.ctx.state
    let blockFilter = 'TRUE'
    if (fromBlock != null && toBlock != null) {
      blockFilter = sql`${{raw: category}} BETWEEN ${fromBlock} AND ${toBlock}`
    } else if (fromBlock != null) {
      blockFilter = sql`${{raw: category}} >= ${fromBlock}`
    } else if (toBlock != null) {
      blockFilter = sql`${{raw: category}} <= ${toBlock}`
    }
    return {raw: blockFilter}
  }
}

module.exports = BlockService
