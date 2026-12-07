const {Service} = require('egg')

class MiscService extends Service {
  async classify(id) {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      const {ctx} = this, db = ctx.model
      ctx.assert(typeof id === 'string' && id.length > 0 && id.length <= 128 && id === id.trim(), 400, 'Invalid search query')
      const E = require('../lib/token-evidence')
      const read = async tx => {
        const t = await E.tip(db, tx)
        ctx.assert(t, 503, 'Canonical SQL checkpoint unavailable')
        if (/^(0|[1-9]\d{0,9})$/.test(id) && Number(id) <= t.height) {
          const block = await db.Block.findOne({where: {height: Number(id)}, attributes: ['height'], transaction: tx})
          if (block) return {type: 'block', id: String(block.height)}
        }
        if (/^[0-9a-f]{64}$/i.test(id)) {
          const binary = Buffer.from(id, 'hex')
          const block = await db.Block.findOne({where: {hash: binary}, attributes: ['height'], transaction: tx})
          if (block && block.height <= t.height) return {type: 'block', id: String(block.height)}
          const row = await db.Transaction.findOne({where: {id: binary}, attributes: ['blockHeight'], transaction: tx})
          if (row && row.blockHeight <= t.height) return {type: 'transaction', id: id.toLowerCase()}
        }
        const {Address} = this.app.qtuminfo.lib
        if (/^[0-9a-f]{40}$/i.test(id)) {
          const row = await db.Contract.findOne({where: {address: Buffer.from(id, 'hex')}, attributes: ['address'], transaction: tx})
          if (row) return {type: 'contract', id: id.toLowerCase()}
        }
        let parsed
        try { parsed = Address.fromString(id, this.app.chain) } catch (_) {}
        if (parsed && ![Address.CONTRACT, Address.EVM_CONTRACT].includes(parsed.type)) {
          const row = await db.Address.findOne({where: {string: id}, attributes: ['string'], transaction: tx})
          if (row && row.string === id) return {type: 'address', id}
        }
        // Only exact, unique names/symbols from authenticated historical evidence.
        const rows = await E.select(db, `SELECT e.height,LOWER(HEX(e.block_hash)) hash,LOWER(HEX(e.evidence_hash)) digest,e.body FROM dwe_token_evidence e JOIN block b ON b.height=e.height AND b.hash=e.block_hash WHERE e.height<=? ORDER BY e.height DESC LIMIT 1`, [t.height], tx)
        if (rows.length === 1) {
          const r = rows[0], d = E.parse(r.body, r.digest)
          if (d.height === r.height && d.hash === r.hash) {
            const hits = d.records.filter(x => x.name.toLowerCase() === id.toLowerCase() || x.symbol.toLowerCase() === id.toLowerCase())
            if (hits.length === 1) return {type: 'contract', id: hits[0].address, coverage: 'HISTORICAL_NAME_MATCH'}
          }
        }
        return {}
      }
      return ctx.state.transaction ? read(ctx.state.transaction) : db.transaction({isolationLevel:'REPEATABLE READ'}, read)
    }

    const db = this.ctx.model
    const {Block, Transaction, Contract, Drc20: QRC20, where, fn, literal} = db
    const {or: $or, like: $like} = this.app.Sequelize.Op
    const {Address} = this.app.qtuminfo.lib
    const {sql} = this.ctx.helper
    const transaction = this.ctx.state.transaction

    if (/^(0|[1-9]\d{0,9})$/.test(id)) {
      let height = Number.parseInt(id)
      if (height <= this.app.blockchainInfo.tip.height) {
        return {type: 'block'}
      }
    }
    if (/^[0-9a-f]{64}$/i.test(id)) {
      if (await Block.findOne({
        where: {hash: Buffer.from(id, 'hex')},
        attributes: ['height']
      })) {
        return {type: 'block'}
      } else if (await Transaction.findOne({
        where: {id: Buffer.from(id, 'hex')},
        attributes: ['_id'],
        transaction
      })) {
        return {type: 'transaction'}
      }
    }

    try {
      let address = Address.fromString(id, this.app.chain)
      if ([Address.CONTRACT, Address.EVM_CONTRACT].includes(address.type)) {
        let contract = await Contract.findOne({
          where: {address: address.data},
          attributes: ['address'],
          transaction
        })
        if (contract) {
          return {type: 'contract'}
        }
      } else {
        return {type: 'address'}
      }
    } catch (err) {}

    let qrc20Results = (await QRC20.findAll({
      where: {
        [$or]: [
          where(fn('LOWER', fn('CONVERT', literal('name USING utf8mb4'))), id.toLowerCase()),
          where(fn('LOWER', fn('CONVERT', literal('symbol USING utf8mb4'))), id.toLowerCase())
        ]
      },
      attributes: ['contractAddress'],
      transaction
    })).map(qrc20 => qrc20.contractAddress)
    if (qrc20Results.length === 0) {
      qrc20Results = (await QRC20.findAll({
        where: {
          [$or]: [
            where(fn('LOWER', fn('CONVERT', literal('name USING utf8mb4'))), {[$like]: ['', ...id.toLowerCase(), ''].join('%')}),
            where(fn('LOWER', fn('CONVERT', literal('name USING utf8mb4'))), {[$like]: `%${id.toLowerCase()}%`}),
            where(fn('LOWER', fn('CONVERT', literal('symbol USING utf8mb4'))), {[$like]: ['', ...id.toLowerCase(), ''].join('%')}),
            where(fn('LOWER', fn('CONVERT', literal('symbol USING utf8mb4'))), {[$like]: `%${id.toLowerCase()}%`})
          ]
        },
        attributes: ['contractAddress'],
        transaction
      })).map(qrc20 => qrc20.contractAddress)
    }
    if (qrc20Results.length) {
      let [{addressHex}] = await db.query(sql`
        SELECT contract.address_string AS address, contract.address AS addressHex FROM (
          SELECT contract_address FROM qrc20_statistics
          WHERE contract_address IN ${qrc20Results}
          ORDER BY transactions DESC LIMIT 1
        ) qrc20_balance
        INNER JOIN contract ON contract.address = qrc20_balance.contract_address
      `, {type: db.QueryTypes.SELECT, transaction})
      return {type: 'contract', address: addressHex.toString('hex'), addressHex: addressHex.toString('hex')}
    }

    return {}
  }

  async getPrices() {
    let apiKey = this.app.config.cmcAPIKey
    if (!apiKey) {
      return {}
    }
    const coinId = 1684
    let [USDResult, CNYResult] = await Promise.all([
      this.ctx.curl('https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest', {
        headers: {
          'X-CMC_PRO_API_KEY': apiKey,
          Accept: 'application/json'
        },
        data: {
          id: coinId,
          convert: 'USD'
        },
        dataType: 'json'
      }),
      this.ctx.curl('https://pro-api.coinmarketcap.com/v1/cryptocurrency/quotes/latest', {
        headers: {
          'X-CMC_PRO_API_KEY': apiKey,
          Accept: 'application/json'
        },
        data: {
          id: coinId,
          convert: 'CNY'
        },
        dataType: 'json'
      })
    ])
    return {
      USD: USDResult.data.data[coinId].quote.USD.price,
      CNY: CNYResult.data.data[coinId].quote.CNY.price
    }
  }
}

module.exports = MiscService
