const {Service} = require('egg')

const CACHE_SECONDS = 5
// the node's mempool listing is ignored beyond this many entries
const MAX_ENTRIES = 50000

class MempoolService extends Service {
  // [{id, firstSeen}] newest first. The node knows when it first saw a
  // transaction; if it cannot be asked, fall back to the indexed order.
  async getMempoolEntries() {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    try {
      let client = new this.app.qtuminfo.rpc(this.app.config.qtuminfo.rpc)
      let entries = await client.rpc({method: 'getrawmempool', params: [true], id: Date.now() % 100000})
      let list = Object.entries(entries || {}).map(([id, entry]) => ({id, firstSeen: Number(entry.time) || null}))
      list.sort((x, y) => y.firstSeen - x.firstSeen || (x.id < y.id ? -1 : 1))
      return list.slice(0, MAX_ENTRIES)
    } catch (err) {
      this.ctx.logger.warn('getrawmempool failed: %s', err.message || err)
    }
    let list = await db.query(sql`
      SELECT id FROM transaction
      WHERE block_height = ${0xffffffff}
      ORDER BY block_height DESC, index_in_block DESC, _id DESC
      LIMIT ${MAX_ENTRIES}
    `, {type: db.QueryTypes.SELECT})
    return list.map(({id}) => ({id: id.toString('hex'), firstSeen: null}))
  }

  // One page of the indexer's mempool_transaction table (first seen by the
  // indexer, newest first), or null when the table does not exist.
  async getIndexedMempoolPage(offset, limit) {
    if (!await this.ctx.service.schema.has('mempool_transaction')) {
      return null
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let [[{totalCount}], rows] = await Promise.all([
      db.query('SELECT COUNT(*) AS totalCount FROM mempool_transaction', {type: db.QueryTypes.SELECT}),
      db.query(sql`
        SELECT tx.id AS id, list.first_seen AS firstSeen FROM (
          SELECT transaction_id, first_seen FROM mempool_transaction
          ORDER BY first_seen DESC, transaction_id DESC
          LIMIT ${offset}, ${limit}
        ) list
        INNER JOIN transaction tx ON tx._id = list.transaction_id
        ORDER BY list.first_seen DESC, list.transaction_id DESC
      `, {type: db.QueryTypes.SELECT})
    ])
    return {
      totalCount: Number(totalCount),
      entries: rows.map(row => ({id: row.id.toString('hex'), firstSeen: row.firstSeen}))
    }
  }

  summarize(transaction, firstSeen) {
    const {OutputScript} = this.app.qtuminfo.lib
    let from = [...new Set(transaction.inputs.map(input => input.address).filter(Boolean))]
    let to = transaction.outputs
      .filter(output => output.address)
      .map(output => ({address: output.address, value: output.value}))
    let types = transaction.outputs.map(output => output.scriptPubKey.type)
    let type = 'transfer'
    if (types.some(item => [OutputScript.EVM_CONTRACT_CREATE, OutputScript.EVM_CONTRACT_CREATE_SENDER].includes(item))) {
      type = 'contract_create'
    } else if (types.some(item => [OutputScript.EVM_CONTRACT_CALL, OutputScript.EVM_CONTRACT_CALL_SENDER].includes(item))) {
      type = 'contract_call'
    }
    let fee = BigInt(transaction.fees)
    return {
      id: transaction.id,
      firstSeen,
      type,
      size: transaction.size,
      weight: transaction.weight,
      fee: fee.toString(),
      // satoshi per virtual byte
      feeRate: transaction.weight ? Math.round(Number(fee) * 4 / transaction.weight * 1000) / 1000 : null,
      from: from.slice(0, 5),
      fromCount: from.length,
      to: to.slice(0, 5),
      toCount: to.length,
      value: transaction.outputValue,
      inputValue: transaction.inputValue
    }
  }

  async getPendingTransactions() {
    let {limit, offset} = this.ctx.state.pagination
    const key = `${this.app.name}:pending:${offset}:${limit}`
    let cached = await this.app.redis.get(key)
    if (cached) {
      return JSON.parse(cached)
    }
    const {transaction: transactionService} = this.ctx.service
    let page = await this.getIndexedMempoolPage(offset, limit)
    let totalCount
    if (page) {
      totalCount = page.totalCount
    } else {
      let entries = await this.getMempoolEntries()
      totalCount = entries.length
      page = {entries: entries.slice(offset, offset + limit)}
    }
    let transactions = []
    for (let {id, firstSeen} of page.entries) {
      // the indexer may not have stored a transaction the node just accepted
      let transaction = await transactionService.getTransaction(Buffer.from(id, 'hex'))
      if (transaction && !transaction.block) {
        transactions.push(this.summarize(await transactionService.transformTransaction(transaction), firstSeen))
      }
    }
    let result = {totalCount, transactions}
    await this.app.redis.set(key, JSON.stringify(result), 'EX', CACHE_SECONDS)
    return result
  }
}

module.exports = MempoolService
