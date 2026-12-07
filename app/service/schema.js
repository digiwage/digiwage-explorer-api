const {Service} = require('egg')

const SCHEMA_TTL = 10 * 60 * 1000
const PROCESSED_TTL = 10 * 1000

// Optional indexer tables and columns (doc/explorer.md, "Indexer extras").
// An older indexer database lacks them; every endpoint that uses them checks
// here first and falls back to the previous computation or an empty result.
class SchemaService extends Service {
  async columns() {
    let cache = this.app.indexerSchema
    if (cache && Date.now() - cache.time < SCHEMA_TTL) {
      return cache.columns
    }
    const db = this.ctx.model
    let rows = await db.query(`
      SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (
        'evm_internal_transaction', 'token_transfer', 'address_summary', 'statistics_daily',
        'mempool_transaction', 'forked_block', 'block', 'contract'
      )
    `, {type: db.QueryTypes.SELECT})
    let columns = new Set()
    for (let {tableName, columnName} of rows) {
      columns.add(tableName)
      columns.add(`${tableName}.${columnName}`)
    }
    this.app.indexerSchema = {time: Date.now(), columns}
    return columns
  }

  // has('token_transfer') or has('block', 'fees')
  async has(table, column) {
    let columns = await this.columns()
    return columns.has(column ? `${table}.${column}` : table)
  }

  // Highest block covered by the indexer's statistics service (block
  // economics, address_summary, statistics_daily), or -1. While the
  // initial sync runs, these lag the tip by up to 500 blocks.
  async processedHeight() {
    let cache = this.app.indexerProcessedHeight
    if (cache && Date.now() - cache.time < PROCESSED_TTL) {
      return cache.height
    }
    let height = -1
    if (await this.has('statistics_daily')) {
      const db = this.ctx.model
      let [row] = await db.query(
        'SELECT MAX(last_height) AS height FROM statistics_daily',
        {type: db.QueryTypes.SELECT}
      )
      if (row && row.height != null) height = Number(row.height)
    }
    this.app.indexerProcessedHeight = {time: Date.now(), height}
    return height
  }
}

module.exports = SchemaService
