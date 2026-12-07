const {Service} = require('egg')
const abiLib = require('../lib/abi')

const TRANSFER_TOPIC = Buffer.from('ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', 'hex')
const COUNT_CACHE_SECONDS = 60
const TOKEN_URI_MAX_LENGTH = 2048

// Token detail pages: WRC20 and WRC721 summaries, WRC721 holders, inventory
// and transfers, and the NFTs held by an address.
class TokenService extends Service {
  // tokenId given as decimal or 0x-prefixed hex -> 32-byte Buffer, or null
  parseTokenId(text) {
    text = String(text == null ? '' : text).trim()
    let value
    try {
      if (/^0x[0-9a-f]{1,64}$/i.test(text)) {
        value = BigInt(text)
      } else if (/^\d{1,78}$/.test(text)) {
        value = BigInt(text)
      } else {
        return null
      }
    } catch (err) {
      return null
    }
    if (value >= 1n << 256n) {
      return null
    }
    return Buffer.from(value.toString(16).padStart(64, '0'), 'hex')
  }

  formatTokenId(buffer) {
    let hex = buffer.toString('hex')
    return {tokenId: hex, tokenIdDecimal: BigInt(`0x${hex || '0'}`).toString()}
  }

  // {name: value, nameHex: hex} for a 20-byte address (see transformHexAddresses)
  formatAddress(name, value) {
    if (value && typeof value === 'object') {
      return {[name]: value.hex.toString('hex'), [`${name}Hex`]: value.hex.toString('hex')}
    }
    return {[name]: value}
  }

  async getCachedCount(key, compute) {
    key = `${this.app.name}:count:${key}`
    let cached = await this.app.redis.get(key)
    if (cached != null) {
      return Number(cached)
    }
    let count = Number(await compute())
    await this.app.redis.set(key, String(count), 'EX', COUNT_CACHE_SECONDS)
    return count
  }

  // Creator, creation transaction and verification state of a contract
  async getContractInfo(contractAddress) {
    const {VerifiedContract} = this.ctx.model
    let [creation, verified] = await Promise.all([
      this.ctx.service.contract.getContractLifecycle(contractAddress),
      VerifiedContract.findOne({where: {contractAddress}, attributes: ['name', 'matchType']})
    ])
    return {
      creator: creation ? creation.creator : null,
      creationTransaction: creation ? creation.transactionId : null,
      creationBlockHeight: creation ? creation.blockHeight : null,
      creationTimestamp: creation ? creation.timestamp : null,
      verified: Boolean(verified),
      verifiedName: verified ? verified.name : null,
      verifiedMatch: verified ? verified.matchType : null
    }
  }

  async getQRC20Summary(contractAddress) {
    const {Drc20: QRC20, Drc20Statistics: QRC20Statistics} = this.ctx.model
    let transaction = this.ctx.state.transaction
    let [token, statistics, info] = await Promise.all([
      QRC20.findOne({where: {contractAddress}, transaction}),
      QRC20Statistics.findOne({where: {contractAddress}, transaction}),
      this.getContractInfo(contractAddress)
    ])
    if (!token) {
      return null
    }
    return {
      address: contractAddress.toString('hex'),
      addressHex: contractAddress.toString('hex'),
      type: 'drc20',
      name: token.name,
      symbol: token.symbol,
      decimals: token.decimals,
      totalSupply: token.totalSupply.toString(),
      version: token.version,
      holders: statistics ? statistics.holders : 0,
      transfers: statistics ? statistics.transactions : 0,
      ...info
    }
  }

  async getQRC721Summary(contractAddress) {
    const db = this.ctx.model
    const {Drc721: QRC721} = db
    const {sql} = this.ctx.helper
    let transaction = this.ctx.state.transaction
    let [token, [counts], transfers, info] = await Promise.all([
      QRC721.findOne({where: {contractAddress}, transaction}),
      db.query(sql`
        SELECT COUNT(*) AS tokens, COUNT(DISTINCT holder) AS holders FROM qrc721_token
        WHERE contract_address = ${contractAddress} AND holder != ${Buffer.alloc(20)}
      `, {type: db.QueryTypes.SELECT, transaction}),
      this.getCachedCount(`drc721-transfers:${contractAddress.toString('hex')}`, async () => {
        let [{count}] = await db.query(sql`
          SELECT COUNT(*) AS count FROM evm_receipt_log
          WHERE address = ${contractAddress} AND topic1 = ${TRANSFER_TOPIC} AND topic4 IS NOT NULL
        `, {type: db.QueryTypes.SELECT, transaction})
        return count
      }),
      this.getContractInfo(contractAddress)
    ])
    if (!token) {
      return null
    }
    return {
      address: contractAddress.toString('hex'),
      addressHex: contractAddress.toString('hex'),
      type: 'drc721',
      name: token.name,
      symbol: token.symbol,
      totalSupply: token.totalSupply.toString(),
      // tokens currently owned (burned tokens excluded)
      tokens: Number(counts.tokens),
      holders: Number(counts.holders),
      transfers,
      ...info
    }
  }

  async getQRC721Holders(contractAddress) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let transaction = this.ctx.state.transaction
    let [[{totalCount, tokens}], list] = await Promise.all([
      db.query(sql`
        SELECT COUNT(DISTINCT holder) AS totalCount, COUNT(*) AS tokens FROM qrc721_token
        WHERE contract_address = ${contractAddress} AND holder != ${Buffer.alloc(20)}
      `, {type: db.QueryTypes.SELECT, transaction}),
      db.query(sql`
        SELECT holder, COUNT(*) AS count FROM qrc721_token
        WHERE contract_address = ${contractAddress} AND holder != ${Buffer.alloc(20)}
        GROUP BY holder
        ORDER BY count DESC, holder ASC
        LIMIT ${offset}, ${limit}
      `, {type: db.QueryTypes.SELECT, transaction})
    ])
    let addresses = await this.ctx.service.contract.transformHexAddresses(list.map(item => item.holder))
    return {
      totalCount: Number(totalCount),
      list: list.map((item, index) => ({
        ...this.formatAddress('address', addresses[index]),
        count: Number(item.count),
        percentage: Number(tokens) ? Number(item.count) / Number(tokens) : 0
      }))
    }
  }

  async getQRC721Inventory(contractAddress) {
    const {Drc721Token: QRC721Token} = this.ctx.model
    const {ne: $ne} = this.app.Sequelize.Op
    let {limit, offset} = this.ctx.state.pagination
    let transaction = this.ctx.state.transaction
    let where = {contractAddress, holder: {[$ne]: Buffer.alloc(20)}}
    let [totalCount, list] = await Promise.all([
      QRC721Token.count({where, transaction}),
      QRC721Token.findAll({
        where,
        attributes: ['tokenId', 'holder'],
        order: [['tokenId', 'ASC']],
        limit,
        offset,
        transaction
      })
    ])
    let addresses = await this.ctx.service.contract.transformHexAddresses(list.map(item => item.holder))
    return {
      totalCount,
      tokens: list.map((item, index) => ({
        ...this.formatTokenId(item.tokenId),
        ...this.formatAddress('owner', addresses[index])
      }))
    }
  }

  // WRC721 Transfer events, newest first. contractAddress null: every
  // WRC721 contract. tokenId: optional 32-byte Buffer.
  async getQRC721Transfers(contractAddress, {tokenId = null, blockFilter = false} = {}) {
    if (this.ctx.state.pagination.reversed !== false) {
      let indexed = await this.getIndexedTransfers({standard: 'drc721', contractAddress, tokenId, blockFilter})
      if (indexed) {
        return indexed
      }
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'
    let transaction = this.ctx.state.transaction
    let conditions = [sql`log.topic1 = ${TRANSFER_TOPIC}`, 'log.topic4 IS NOT NULL']
    if (contractAddress) {
      conditions.push(sql`log.address = ${contractAddress}`)
    } else {
      conditions.push('log.address IN (SELECT contract_address FROM qrc721)')
    }
    if (tokenId) {
      conditions.push(sql`log.topic4 = ${tokenId}`)
    }
    if (blockFilter) {
      conditions.push(this.ctx.service.block.getRawBlockFilter('log.block_height').raw)
    }
    let filter = conditions.join(' AND ')
    let countKey = `drc721-transfers:${contractAddress ? contractAddress.toString('hex') : 'all'}:${tokenId ? tokenId.toString('hex') : ''}:${filter.length}`
    let countQuery = async () => {
      let [{count}] = await db.query(`SELECT COUNT(*) AS count FROM evm_receipt_log log WHERE ${filter}`, {
        type: db.QueryTypes.SELECT, transaction
      })
      return count
    }
    let [totalCount, list] = await Promise.all([
      blockFilter || tokenId ? countQuery() : this.getCachedCount(countKey, countQuery),
      db.query(sql`
        SELECT
          tx.id AS transactionId, receipt.output_index AS outputIndex, receipt.block_height AS blockHeight,
          header.hash AS blockHash, header.timestamp AS timestamp,
          list.log_index AS logIndex, list.address AS contractAddress,
          list.topic2 AS topic2, list.topic3 AS topic3, list.topic4 AS topic4,
          qrc721.name AS name, qrc721.symbol AS symbol
        FROM (
          SELECT _id, receipt_id, log_index, address, topic2, topic3, topic4 FROM evm_receipt_log log
          WHERE ${{raw: filter}}
          ORDER BY _id ${{raw: order}} LIMIT ${offset}, ${limit}
        ) list
        INNER JOIN evm_receipt receipt ON receipt._id = list.receipt_id
        INNER JOIN transaction tx ON tx._id = receipt.transaction_id
        LEFT JOIN header ON header.height = receipt.block_height
        LEFT JOIN qrc721 ON qrc721.contract_address = list.address
        ORDER BY list._id ${{raw: order}}
      `, {type: db.QueryTypes.SELECT, transaction})
    ])
    let addresses = await this.ctx.service.contract.transformHexAddresses(
      list.map(item => [item.topic2.slice(12), item.topic3.slice(12)]).flat()
    )
    return {
      totalCount: Number(totalCount),
      transactions: list.map((item, index) => ({
        transactionId: item.transactionId.toString('hex'),
        outputIndex: item.outputIndex,
        logIndex: item.logIndex,
        blockHeight: item.blockHeight === 0xffffffff ? null : item.blockHeight,
        blockHash: item.blockHash ? item.blockHash.toString('hex') : null,
        timestamp: item.timestamp,
        token: {
          address: item.contractAddress.toString('hex'),
          name: item.name ? item.name.toString() : null,
          symbol: item.symbol ? item.symbol.toString() : null
        },
        ...this.formatAddress('from', addresses[index * 2]),
        ...this.formatAddress('to', addresses[index * 2 + 1]),
        ...this.formatTokenId(item.topic4)
      }))
    }
  }

  // ---- Decoded transfers (indexer table token_transfer) ----

  // Token transfers newest first, from the indexer's decoded Transfer events.
  // standard: 'drc20' | 'drc721'; contractAddress: one token; tokenId: one
  // NFT; parties: 20-byte addresses whose incoming and outgoing transfers are
  // listed (each row gets a direction). Returns null without token_transfer.
  async getIndexedTransfers({standard, contractAddress = null, tokenId = null, parties = null, blockFilter = false}) {
    if (!await this.ctx.service.schema.has('token_transfer')) {
      return null
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let transaction = this.ctx.state.transaction
    let conditions = [sql`standard = ${standard}`]
    if (contractAddress) {
      conditions.push(sql`contract_address = ${contractAddress}`)
    }
    if (tokenId) {
      conditions.push(sql`token_id = ${tokenId}`)
    }
    if (blockFilter) {
      conditions.push(this.ctx.service.block.getRawBlockFilter('block_height').raw)
    }
    let filter = conditions.join(' AND ')
    const ORDER = 'block_height DESC, index_in_block DESC, output_index DESC, log_index DESC, batch_index DESC'
    let totalCount
    let ids
    if (parties) {
      if (parties.length === 0) {
        return {totalCount: 0, transactions: []}
      }
      // outgoing, then incoming from others: each branch is an index range
      let branches = [
        sql`from_address IN ${parties}`,
        sql`to_address IN ${parties} AND from_address NOT IN ${parties}`
      ]
      let counts = await Promise.all(branches.map(branch => db.query(
        `SELECT COUNT(*) AS count FROM token_transfer WHERE ${branch} AND ${filter}`,
        {type: db.QueryTypes.SELECT, transaction}
      )))
      totalCount = counts.reduce((sum, [{count}]) => sum + Number(count), 0)
      if (totalCount === 0 || offset >= totalCount) {
        return {totalCount, transactions: []}
      }
      let window = offset + limit
      ids = (await db.query(`
        SELECT _id FROM (
          ${branches.map(branch => `(
            SELECT _id, block_height, index_in_block, output_index, log_index, batch_index FROM token_transfer
            WHERE ${branch} AND ${filter} ORDER BY ${ORDER} LIMIT ${window}
          )`).join(' UNION ALL ')}
        ) list
        ORDER BY ${ORDER}
        LIMIT ${offset}, ${limit}
      `, {type: db.QueryTypes.SELECT, transaction})).map(row => row._id)
    } else {
      let countQuery = async () => {
        let [{count}] = await db.query(`SELECT COUNT(*) AS count FROM token_transfer WHERE ${filter}`, {
          type: db.QueryTypes.SELECT, transaction
        })
        return count
      }
      let countKey = `token-transfers:${standard}:${contractAddress ? contractAddress.toString('hex') : 'all'}`
      let result = await Promise.all([
        blockFilter || tokenId ? countQuery().then(Number) : this.getCachedCount(countKey, countQuery),
        db.query(`SELECT _id FROM token_transfer WHERE ${filter} ORDER BY ${ORDER} LIMIT ${offset}, ${limit}`, {
          type: db.QueryTypes.SELECT, transaction
        }).then(rows => rows.map(row => row._id))
      ])
      totalCount = result[0]
      ids = result[1]
    }
    return {totalCount, transactions: await this.describeTransfers(ids, parties)}
  }

  async describeTransfers(ids, parties) {
    if (ids.length === 0) {
      return []
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let rows = await db.query(sql`
      SELECT
        t._id AS _id, tx.id AS transactionId, t.output_index AS outputIndex, t.log_index AS logIndex,
        t.batch_index AS batchIndex, t.block_height AS blockHeight, header.hash AS blockHash, header.timestamp AS timestamp,
        t.contract_address AS contractAddress, t.standard AS standard, t.from_address AS fromAddress, t.to_address AS toAddress,
        t.token_id AS tokenId, t.value AS value,
        COALESCE(qrc20.name, qrc721.name) AS name, COALESCE(qrc20.symbol, qrc721.symbol) AS symbol, qrc20.decimals AS decimals
      FROM token_transfer t
      INNER JOIN transaction tx ON tx._id = t.transaction_id
      LEFT JOIN header ON header.height = t.block_height
      LEFT JOIN qrc20 ON qrc20.contract_address = t.contract_address
      LEFT JOIN qrc721 ON qrc721.contract_address = t.contract_address
      WHERE t._id IN ${ids}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    let byId = new Map(rows.map(row => [String(row._id), row]))
    let list = ids.map(id => byId.get(String(id))).filter(Boolean)
    let addresses = await this.ctx.service.contract.transformHexAddresses(
      list.map(item => [item.fromAddress, item.toAddress]).flat()
    )
    let own = new Set((parties || []).map(party => party.toString('hex')))
    return list.map((item, index) => {
      let direction
      if (parties) {
        let out = own.has(item.fromAddress.toString('hex'))
        let incoming = own.has(item.toAddress.toString('hex'))
        direction = 'in'
        if (out) {
          direction = incoming ? 'self' : 'out'
        }
      }
      return {
        transactionId: item.transactionId.toString('hex'),
        outputIndex: item.outputIndex,
        logIndex: item.logIndex,
        ...item.standard === 'drc1155' ? {batchIndex: item.batchIndex} : {},
        blockHeight: item.blockHeight === 0xffffffff ? null : item.blockHeight,
        blockHash: item.blockHash ? item.blockHash.toString('hex') : null,
        timestamp: item.timestamp,
        token: {
          address: item.contractAddress.toString('hex'),
          name: item.name ? item.name.toString() : null,
          symbol: item.symbol ? item.symbol.toString() : null,
          ...item.standard === 'drc20' ? {decimals: item.decimals == null ? null : item.decimals} : {}
        },
        ...this.formatAddress('from', addresses[index * 2]),
        ...this.formatAddress('to', addresses[index * 2 + 1]),
        ...item.standard === 'drc20'
          ? {value: BigInt(`0x${item.value ? item.value.toString('hex') || '0' : '0'}`).toString()}
          : this.formatTokenId(item.tokenId || Buffer.alloc(32)),
        ...direction ? {direction} : {}
      }
    })
  }

  // One NFT: owner, tokenURI (asked from the node) and latest transfers
  async getQRC721Token(contractAddress, tokenId) {
    const {Drc721Token: QRC721Token} = this.ctx.model
    let row = await QRC721Token.findOne({
      where: {contractAddress, tokenId},
      attributes: ['holder'],
      transaction: this.ctx.state.transaction
    })
    let [owner] = row ? await this.ctx.service.contract.transformHexAddresses([row.holder]) : [null]
    let tokenURI = null
    try {
      let iface = abiLib.createInterface(abiLib.standardABIs.drc721)
      let data = Buffer.from(iface.encodeFunctionData('tokenURI', [`0x${tokenId.toString('hex')}`]).slice(2), 'hex')
      let result = await this.ctx.service.contract.callContract(contractAddress, data)
      let execution = result && result.executionResult
      if (execution && execution.excepted === 'None' && execution.output) {
        let [uri] = iface.decodeFunctionResult('tokenURI', `0x${execution.output}`)
        tokenURI = String(uri).slice(0, TOKEN_URI_MAX_LENGTH)
      }
    } catch (err) {}
    this.ctx.state.pagination = {limit: 25, offset: 0, reversed: true}
    let {totalCount, transactions} = await this.getQRC721Transfers(contractAddress, {tokenId})
    return {
      contract: contractAddress.toString('hex'),
      ...this.formatTokenId(tokenId),
      exists: Boolean(row),
      burned: Boolean(row) && row.holder.equals(Buffer.alloc(20)),
      ...this.formatAddress('owner', row && !row.holder.equals(Buffer.alloc(20)) ? owner : null),
      tokenURI,
      transferCount: totalCount,
      transfers: transactions
    }
  }

  // NFTs owned by the given 20-byte addresses
  async getAddressQRC721Tokens(hexAddresses) {
    if (hexAddresses.length === 0) {
      return {totalCount: 0, tokens: []}
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let transaction = this.ctx.state.transaction
    let [[{totalCount}], list] = await Promise.all([
      db.query(sql`
        SELECT COUNT(*) AS totalCount FROM qrc721_token WHERE holder IN ${hexAddresses}
      `, {type: db.QueryTypes.SELECT, transaction}),
      db.query(sql`
        SELECT list.contract_address AS contractAddress, list.token_id AS tokenId,
          qrc721.name AS name, qrc721.symbol AS symbol
        FROM (
          SELECT contract_address, token_id FROM qrc721_token
          WHERE holder IN ${hexAddresses}
          ORDER BY contract_address ASC, token_id ASC
          LIMIT ${offset}, ${limit}
        ) list
        LEFT JOIN qrc721 ON qrc721.contract_address = list.contract_address
        ORDER BY list.contract_address ASC, list.token_id ASC
      `, {type: db.QueryTypes.SELECT, transaction})
    ])
    return {
      totalCount: Number(totalCount),
      tokens: list.map(item => ({
        address: item.contractAddress.toString('hex'),
        addressHex: item.contractAddress.toString('hex'),
        name: item.name ? item.name.toString() : null,
        symbol: item.symbol ? item.symbol.toString() : null,
        ...this.formatTokenId(item.tokenId)
      }))
    }
  }
}

TokenService.TRANSFER_TOPIC = TRANSFER_TOPIC

module.exports = TokenService
