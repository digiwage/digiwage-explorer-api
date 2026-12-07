const {Service} = require('egg')

// at most this many tokens of each kind are searchable by name
const DIRECTORY_LIMIT = 20000
const DIRECTORY_SECONDS = 300

let directoryCache = {expires: 0, list: null}

class SearchService extends Service {
  // Token names and symbols are stored unindexed, so they are never searched
  // in the database: a compact directory of all tokens is cached instead.
  async getTokenDirectory() {
    if (directoryCache.list && directoryCache.expires > Date.now()) {
      return directoryCache.list
    }
    const key = `${this.app.name}:token-directory`
    let cached = await this.app.redis.get(key)
    let list
    if (cached) {
      list = JSON.parse(cached)
    } else {
      const db = this.ctx.model
      const {sql} = this.ctx.helper
      let [wrc20, wrc721] = await Promise.all([
        db.query(sql`
          SELECT wrc20.contract_address AS address, wrc20.name AS name, wrc20.symbol AS symbol,
            wrc20.decimals AS decimals, wrc20_statistics.holders AS holders
          FROM wrc20
          LEFT JOIN wrc20_statistics ON wrc20_statistics.contract_address = wrc20.contract_address
          LIMIT ${DIRECTORY_LIMIT}
        `, {type: db.QueryTypes.SELECT}),
        db.query(sql`
          SELECT contract_address AS address, name, symbol FROM wrc721 LIMIT ${DIRECTORY_LIMIT}
        `, {type: db.QueryTypes.SELECT})
      ])
      list = [
        ...wrc20.map(item => ({
          type: 'wrc20',
          address: item.address.toString('hex'),
          name: item.name.toString(),
          symbol: item.symbol.toString(),
          decimals: item.decimals,
          holders: item.holders || 0
        })),
        ...wrc721.map(item => ({
          type: 'wrc721',
          address: item.address.toString('hex'),
          name: item.name.toString(),
          symbol: item.symbol.toString(),
          holders: 0
        }))
      ]
      await this.app.redis.set(key, JSON.stringify(list), 'EX', DIRECTORY_SECONDS)
    }
    for (let item of list) {
      item.nameKey = item.name.toLowerCase()
      item.symbolKey = item.symbol.toLowerCase()
    }
    directoryCache = {expires: Date.now() + DIRECTORY_SECONDS * 1000 / 5, list}
    return list
  }

  async describeContract(address) {
    const {Contract, VerifiedContract} = this.ctx.model
    let contract = await Contract.findOne({
      where: {address},
      attributes: ['address', 'type'],
      transaction: this.ctx.state.transaction
    })
    if (!contract) {
      return null
    }
    let hex = address.toString('hex')
    let [directory, verified] = await Promise.all([
      this.getTokenDirectory(),
      VerifiedContract.findOne({where: {contractAddress: address}, attributes: ['name']})
    ])
    let token = directory.find(item => item.address === hex)
    return {
      type: 'contract',
      address: hex,
      contractType: {wrc20: 'wrc20', wrc721: 'wrc721'}[contract.type] || contract.type || null,
      name: (token || verified || {}).name || null,
      symbol: token ? token.symbol : null,
      verified: Boolean(verified)
    }
  }

  async search(query, limit = 10) {
    const {Header, Transaction, VerifiedContract} = this.ctx.model
    const {like: $like} = this.app.Sequelize.Op
    const {Address} = this.app.chainlib.lib
    const transaction = this.ctx.state.transaction
    let results = []

    if (/^(0|[1-9]\d{0,9})$/.test(query)) {
      let height = Number.parseInt(query)
      if (height <= this.app.blockchainInfo.tip.height) {
        let header = await Header.findOne({where: {height}, attributes: ['hash', 'timestamp'], transaction})
        if (header) {
          results.push({type: 'block', height, hash: header.hash.toString('hex'), timestamp: header.timestamp})
        }
      }
    }

    let hex = query.replace(/^0x/i, '').toLowerCase()
    if (/^[0-9a-f]{64}$/.test(hex)) {
      let id = Buffer.from(hex, 'hex')
      let [header, tx] = await Promise.all([
        Header.findOne({where: {hash: id}, attributes: ['height', 'timestamp'], transaction}),
        Transaction.findOne({where: {id}, attributes: ['blockHeight'], transaction})
      ])
      if (header) {
        results.push({type: 'block', height: header.height, hash: hex, timestamp: header.timestamp})
      }
      if (tx) {
        results.push({type: 'transaction', id: hex, blockHeight: tx.blockHeight === 0xffffffff ? null : tx.blockHeight})
      }
    } else if (/^[0-9a-f]{40}$/.test(hex)) {
      let contract = await this.describeContract(Buffer.from(hex, 'hex'))
      if (contract) results.push(contract)
    } else {
      try {
        let address = Address.fromString(query, this.app.chain)
        if ([Address.CONTRACT, Address.EVM_CONTRACT].includes(address.type)) {
          let contract = await this.describeContract(address.data)
          if (contract) results.push(contract)
        } else if (address.type) {
          results.push({type: 'address', address: query})
        }
      } catch (err) {}
    }

    // names: only for text that is not an identifier
    if (results.length === 0 && query.length <= 64) {
      let text = query.toLowerCase()
      let directory = await this.getTokenDirectory()
      let rank = item => [
        item.symbolKey === text, item.nameKey === text, item.symbolKey.startsWith(text), true
      ].indexOf(true)
      let tokens = directory
        .filter(item => item.symbolKey.startsWith(text) || item.nameKey.startsWith(text))
        .sort((x, y) => rank(x) - rank(y) || y.holders - x.holders || (x.address < y.address ? -1 : 1))
        .slice(0, limit)
      for (let token of tokens) {
        results.push({
          type: 'token',
          tokenType: token.type,
          address: token.address,
          name: token.name,
          symbol: token.symbol,
          ...token.type === 'wrc20' ? {decimals: token.decimals, holders: token.holders} : {}
        })
      }
      // contract names are identifiers: an indexed prefix lookup
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(query)) {
        let seen = new Set(results.map(item => item.address))
        let verified = await VerifiedContract.findAll({
          where: {name: {[$like]: `${query.replace(/[\\%_]/g, '\\$&')}%`}},
          attributes: ['contractAddress', 'name', 'matchType'],
          order: [['name', 'ASC']],
          limit
        })
        for (let row of verified) {
          let address = row.contractAddress.toString('hex')
          if (!seen.has(address)) {
            results.push({type: 'contract', address, contractType: null, name: row.name, symbol: null, verified: true})
          }
        }
      }
    }
    return results.slice(0, limit * 2)
  }
}

module.exports = SearchService
