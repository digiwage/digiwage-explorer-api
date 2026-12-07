const {PassThrough} = require('stream')
const {Service} = require('egg')

const TRANSFER_TOPIC = Buffer.from('ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', 'hex')
const CHUNK = 500
const UNCONFIRMED = 0xffffffff

// Fixed-point string of an integer amount: 123456789, 8 -> "1.23456789"
function formatUnits(value, decimals) {
  value = BigInt(value)
  let negative = value < 0n
  if (negative) value = -value
  let text = value.toString()
  if (decimals > 0) {
    text = text.padStart(decimals + 1, '0')
    let fraction = text.slice(-decimals).replace(/0+$/, '')
    text = text.slice(0, -decimals) + (fraction ? `.${fraction}` : '')
  }
  return (negative ? '-' : '') + text
}

// Free text (token names, symbols) comes from contract deployers: neutralize
// spreadsheet formulas as well as quoting.
function textCell(value) {
  let text = value == null ? '' : String(value)
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`
  }
  return cell(text)
}

function cell(value) {
  let text = value == null ? '' : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function row(cells) {
  return `${cells.join(',')}\r\n`
}

function dateTime(timestamp) {
  if (timestamp == null) return ''
  return new Date(timestamp * 1000).toISOString()
    .replace('T', ' ')
    .replace('.000Z', '')
}

// CSV downloads of an address's transactions and token transfers. Rows are
// read in chunks and streamed, newest first, capped at csvExport.maxRows.
class ExportService extends Service {
  // {limit, fromBlock, toBlock} from the query string
  parseOptions(query) {
    const {ctx} = this
    let maxRows = this.app.config.csvExport.maxRows
    let limit = query.limit == null ? maxRows : Number(query.limit)
    ctx.assert(Number.isInteger(limit) && limit > 0, 400, 'limit must be a positive integer')
    let fromBlock = query.fromBlock == null ? 0 : Number(query.fromBlock)
    let toBlock = query.toBlock == null ? UNCONFIRMED - 1 : Number(query.toBlock)
    ctx.assert(Number.isInteger(fromBlock) && fromBlock >= 0, 400, 'fromBlock must be a block height')
    ctx.assert(Number.isInteger(toBlock) && toBlock >= fromBlock, 400, 'toBlock must be a block height >= fromBlock')
    return {limit: Math.min(limit, maxRows), fromBlock, toBlock: Math.min(toBlock, UNCONFIRMED - 1)}
  }

  // Starts the response; `produce(write)` is awaited in the background.
  stream(filename, header, produce) {
    const {ctx} = this
    let output = new PassThrough()
    ctx.set('Content-Type', 'text/csv; charset=utf-8')
    ctx.set('Cache-Control', 'no-store')
    ctx.attachment(filename)
    ctx.body = output
    output.write(`\ufeff${row(header)}`)
    produce(cells => output.write(row(cells)))
      .catch(err => {
        ctx.logger.error('csv export failed', err)
        output.write(row(['# export aborted: internal error']))
      })
      .finally(() => output.end())
  }

  async exportTransactions(address, options) {
    const {ctx} = this
    ctx.assert(address.addressIds.length === 1, 400, 'export one address at a time')
    let addressId = address.addressIds[0]
    let name = ctx.params.address
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let lastPoW = Number.isFinite(this.app.chain.lastPoWBlockHeight) ? this.app.chain.lastPoWBlockHeight : -1
    this.stream(`${name}-transactions.csv`, [
      'TxHash', 'BlockHeight', 'UnixTimestamp', 'DateTime (UTC)', 'Type', 'Value_IN (WAGE)', 'Value_OUT (WAGE)', 'TxnFee (WAGE)'
    ], async write => {
      for (let offset = 0; offset < options.limit; offset += CHUNK) {
        let list = await db.query(sql`
          SELECT
            tx.id AS id, tx._id AS _id, list.block_height AS blockHeight, list.index_in_block AS indexInBlock,
            list.value AS value, header.timestamp AS timestamp
          FROM (
            SELECT transaction_id, block_height, index_in_block, value FROM balance_change
            WHERE address_id = ${addressId} AND block_height BETWEEN ${options.fromBlock} AND ${options.toBlock}
            ORDER BY block_height DESC, index_in_block DESC, transaction_id DESC
            LIMIT ${offset}, ${Math.min(CHUNK, options.limit - offset)}
          ) list
          INNER JOIN transaction tx ON tx._id = list.transaction_id
          LEFT JOIN header ON header.height = list.block_height
          ORDER BY list.block_height DESC, list.index_in_block DESC, list.transaction_id DESC
        `, {type: db.QueryTypes.SELECT})
        if (list.length === 0) break
        let ids = list.map(item => item._id)
        let [inputs, outputs] = await Promise.all([
          db.query(sql`
            SELECT transaction_id AS id, SUM(value) AS value FROM transaction_input
            WHERE transaction_id IN ${ids} GROUP BY transaction_id
          `, {type: db.QueryTypes.SELECT}),
          db.query(sql`
            SELECT transaction_id AS id, SUM(value) AS value FROM transaction_output
            WHERE transaction_id IN ${ids} GROUP BY transaction_id
          `, {type: db.QueryTypes.SELECT})
        ])
        let inputMap = new Map(inputs.map(item => [String(item.id), BigInt(item.value)]))
        let outputMap = new Map(outputs.map(item => [String(item.id), BigInt(item.value)]))
        for (let item of list) {
          let value = BigInt(item.value)
          let type = 'transfer'
          if (item.indexInBlock === 0) {
            type = 'coinbase'
          } else if (item.indexInBlock === 1 && item.blockHeight > lastPoW) {
            type = 'coinstake'
          }
          let fee = ''
          if (type === 'transfer') {
            let spent = (inputMap.get(String(item._id)) || 0n) - (outputMap.get(String(item._id)) || 0n)
            fee = formatUnits(spent > 0n ? spent : 0n, 8)
          }
          write([
            item.id.toString('hex'), item.blockHeight, item.timestamp, dateTime(item.timestamp), type,
            value > 0n ? formatUnits(value, 8) : '0', value < 0n ? formatUnits(-value, 8) : '0', fee
          ])
        }
        if (list.length < CHUNK) break
      }
    })
  }

  // kind: 'wrc20' or 'wrc721'
  async exportTokenTransfers(address, kind, options) {
    const {ctx} = this
    const {Address: RawAddress} = this.app.chainlib.lib
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let hexAddresses = address.rawAddresses
      .filter(item => item.type === RawAddress.PAY_TO_PUBLIC_KEY_HASH)
      .map(item => item.data)
    ctx.assert(hexAddresses.length > 0 && hexAddresses.length <= 10, 400, 'token transfers exist for P2PKH addresses only')
    let own = new Set(hexAddresses.map(item => item.toString('hex')))
    let topics = hexAddresses.map(item => Buffer.concat([Buffer.alloc(12), item]))
    let isNFT = kind === 'wrc721'
    let shape = isNFT ? 'log.topic4 IS NOT NULL' : 'log.topic3 IS NOT NULL AND log.topic4 IS NULL'
    let table = isNFT ? 'wrc721' : 'wrc20'
    this.stream(`${ctx.params.address}-${kind}-transfers.csv`, [
      'TxHash', 'BlockHeight', 'UnixTimestamp', 'DateTime (UTC)', 'From', 'To', 'Direction',
      ...isNFT ? ['TokenId'] : ['Value'],
      'TokenName', 'TokenSymbol', 'ContractAddress'
    ], async write => {
      for (let offset = 0; offset < options.limit; offset += CHUNK) {
        let list = await db.query(sql`
          SELECT
            tx.id AS id, receipt.block_height AS blockHeight, header.timestamp AS timestamp,
            list.address AS contract, list.topic2 AS topic2, list.topic3 AS topic3, list.topic4 AS topic4, list.data AS data,
            token.name AS name, token.symbol AS symbol ${{raw: isNFT ? '' : ', token.decimals AS decimals'}}
          FROM (
            SELECT _id, receipt_id, address, topic2, topic3, topic4, data FROM evm_receipt_log log
            WHERE log.topic1 = ${TRANSFER_TOPIC} AND ${{raw: shape}}
              AND (log.topic2 IN ${topics} OR log.topic3 IN ${topics})
              AND log.block_height BETWEEN ${options.fromBlock} AND ${options.toBlock}
              AND log.address IN (SELECT contract_address FROM ${{raw: table}})
            ORDER BY _id DESC
            LIMIT ${offset}, ${Math.min(CHUNK, options.limit - offset)}
          ) list
          INNER JOIN ${{raw: table}} token ON token.contract_address = list.address
          INNER JOIN evm_receipt receipt ON receipt._id = list.receipt_id
          INNER JOIN transaction tx ON tx._id = receipt.transaction_id
          LEFT JOIN header ON header.height = receipt.block_height
          ORDER BY list._id DESC
        `, {type: db.QueryTypes.SELECT})
        if (list.length === 0) break
        let addresses = await this.ctx.service.contract.transformHexAddresses(
          list.map(item => [item.topic2.slice(12), item.topic3.slice(12)]).flat()
        )
        let show = value => {
          if (value && typeof value === 'object') return value.hex.toString('hex')
          return value || ''
        }
        list.forEach((item, index) => {
          let from = item.topic2.slice(12).toString('hex')
          let to = item.topic3.slice(12).toString('hex')
          let direction = 'OUT'
          if (own.has(from) && own.has(to)) {
            direction = 'SELF'
          } else if (own.has(to)) {
            direction = 'IN'
          }
          write([
            item.id.toString('hex'), item.blockHeight, item.timestamp, dateTime(item.timestamp),
            show(addresses[index * 2]), show(addresses[index * 2 + 1]), direction,
            isNFT
              ? BigInt(`0x${item.topic4.toString('hex')}`).toString()
              : formatUnits(BigInt(`0x${item.data.toString('hex') || '0'}`), item.decimals),
            textCell(item.name.toString()), textCell(item.symbol.toString()), item.contract.toString('hex')
          ])
        })
        if (list.length < CHUNK) break
      }
    })
  }
}

module.exports = ExportService
