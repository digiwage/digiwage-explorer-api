const {Service} = require('egg')

// Internal transactions: value moved by contract executions, as recorded by
// the indexer in evm_internal_transaction (reconstructed from condensing
// transactions; multi-party splits are flagged `approximate`). Every list is
// newest first and bounded by the pagination limit.
class InternalTransactionService extends Service {
  async available() {
    return await this.ctx.service.schema.has('evm_internal_transaction')
  }

  // rows of evm_internal_transaction (_id list, in display order) -> API objects
  async describe(ids) {
    if (ids.length === 0) {
      return []
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let rows = await db.query(sql`
      SELECT
        it._id AS _id, it.position AS position, it.block_height AS blockHeight, it.index_in_block AS indexInBlock,
        it.type AS type, it.value AS value, it.success AS success, it.approximate AS approximate,
        tx.id AS transactionId, carrier.id AS carrierTransactionId,
        header.hash AS blockHash, header.timestamp AS timestamp,
        from_address.string AS fromAddressString, from_address.type AS fromType, from_address.data AS fromData,
        to_address.string AS toAddressString, to_address.type AS toType, to_address.data AS toData
      FROM evm_internal_transaction it
      INNER JOIN transaction tx ON tx._id = it.transaction_id
      LEFT JOIN transaction carrier ON carrier._id = it.carrier_transaction_id
      LEFT JOIN header ON header.height = it.block_height
      INNER JOIN address from_address ON from_address._id = it.from_address_id
      INNER JOIN address to_address ON to_address._id = it.to_address_id
      WHERE it._id IN ${ids}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let byId = new Map(rows.map(row => [String(row._id), row]))
    const party = (string, type, data) => {
      let isContract = type >= db.Address.parseType('contract')
      return isContract
        ? {address: data.toString('hex'), isContract: true}
        : {address: string, isContract: false}
    }
    let list = ids.map(id => byId.get(String(id))).filter(Boolean)
    return list.map(row => {
      let from = party(row.fromAddressString, row.fromType, row.fromData)
      let to = party(row.toAddressString, row.toType, row.toData)
      let mempool = row.blockHeight === 0xffffffff
      return {
        transactionId: row.transactionId.toString('hex'),
        carrierTransactionId: row.carrierTransactionId ? row.carrierTransactionId.toString('hex') : null,
        position: row.position,
        blockHeight: mempool ? null : row.blockHeight,
        blockHash: !mempool && row.blockHash ? row.blockHash.toString('hex') : null,
        timestamp: mempool ? null : row.timestamp,
        type: row.type,
        from: from.address,
        fromIsContract: from.isContract,
        to: to.address,
        toIsContract: to.isContract,
        value: BigInt(row.value).toString(),
        success: Boolean(row.success),
        approximate: Boolean(row.approximate)
      }
    })
  }

  // internal transactions of one transaction (the originating contract tx,
  // or the condensing tx that carried them)
  async getTransactionInternalTransactions(id) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let [tx] = await db.query(sql`SELECT _id FROM transaction WHERE id = ${id}`, {
      type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction
    })
    if (!tx) {
      return null
    }
    if (!await this.available()) {
      return {totalCount: 0, approximate: false, transactions: []}
    }
    let [{totalCount, approximate}] = await db.query(sql`
      SELECT COUNT(*) AS totalCount, COALESCE(MAX(approximate), 0) AS approximate FROM (
        SELECT _id, approximate FROM evm_internal_transaction WHERE transaction_id = ${tx._id}
        UNION
        SELECT _id, approximate FROM evm_internal_transaction WHERE carrier_transaction_id = ${tx._id}
      ) list
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let ids = []
    if (totalCount > 0) {
      let rows = await db.query(sql`
      SELECT _id FROM (
        SELECT _id, position FROM evm_internal_transaction WHERE transaction_id = ${tx._id}
        UNION
        SELECT _id, position FROM evm_internal_transaction WHERE carrier_transaction_id = ${tx._id}
      ) list
      ORDER BY position ASC, _id ASC
      LIMIT ${offset}, ${limit}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      ids = rows.map(row => row._id)
    }
    return {
      totalCount: Number(totalCount),
      approximate: Boolean(Number(approximate)),
      transactions: await this.describe(ids)
    }
  }

  // internal transactions sent or received by any of addressIds
  async getAddressInternalTransactions(addressIds) {
    if (addressIds.length === 0 || !await this.available()) {
      return {totalCount: 0, transactions: []}
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let blockFilter = this.ctx.service.block.getRawBlockFilter('block_height')
    let [{fromCount}, {toCount}] = await Promise.all([
      db.query(sql`
        SELECT COUNT(*) AS fromCount FROM evm_internal_transaction
        WHERE from_address_id IN ${addressIds} AND ${blockFilter}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction}).then(rows => rows[0]),
      db.query(sql`
        SELECT COUNT(*) AS toCount FROM evm_internal_transaction
        WHERE to_address_id IN ${addressIds} AND from_address_id NOT IN ${addressIds} AND ${blockFilter}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction}).then(rows => rows[0])
    ])
    let totalCount = Number(fromCount) + Number(toCount)
    if (totalCount === 0 || offset >= totalCount) {
      return {totalCount, transactions: []}
    }
    // each branch reads at most offset + limit index entries
    let window = offset + limit
    let ids = (await db.query(sql`
      SELECT _id FROM (
        (
          SELECT _id, block_height, index_in_block, position FROM evm_internal_transaction
          WHERE from_address_id IN ${addressIds} AND ${blockFilter}
          ORDER BY block_height DESC, index_in_block DESC, position DESC
          LIMIT ${window}
        ) UNION ALL (
          SELECT _id, block_height, index_in_block, position FROM evm_internal_transaction
          WHERE to_address_id IN ${addressIds} AND from_address_id NOT IN ${addressIds} AND ${blockFilter}
          ORDER BY block_height DESC, index_in_block DESC, position DESC
          LIMIT ${window}
        )
      ) list
      ORDER BY block_height DESC, index_in_block DESC, position DESC, _id DESC
      LIMIT ${offset}, ${limit}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})).map(row => row._id)
    return {totalCount, transactions: await this.describe(ids)}
  }

  // chain-wide feed; the total is cached for a minute
  async getAllInternalTransactions() {
    if (!await this.available()) {
      return {totalCount: 0, transactions: []}
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let {fromBlock, toBlock} = this.ctx.state
    let filtered = fromBlock != null && fromBlock > 1 || toBlock != null
    let blockFilter = this.ctx.service.block.getRawBlockFilter('block_height')
    let count = async () => {
      let [{count}] = await db.query(sql`
        SELECT COUNT(*) AS count FROM evm_internal_transaction WHERE ${blockFilter}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      return count
    }
    let totalCount = filtered
      ? Number(await count())
      : await this.ctx.service.token.getCachedCount('internal-transactions', count)
    let ids = (await db.query(sql`
      SELECT _id FROM evm_internal_transaction
      WHERE ${blockFilter}
      ORDER BY block_height DESC, index_in_block DESC, position DESC
      LIMIT ${offset}, ${limit}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})).map(row => row._id)
    return {totalCount, transactions: await this.describe(ids)}
  }
}

module.exports = InternalTransactionService
