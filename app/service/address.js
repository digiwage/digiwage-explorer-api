const {Service} = require('egg')

class AddressService extends Service {
  async getAddressSummary(addressIds, p2pkhAddressIds, rawAddresses) {
    const {Address} = this.ctx.app.chainlib.lib
    const {Block} = this.ctx.model
    const {balance: balanceService, wrc20: wrc20Service, wrc721: wrc721Service} = this.ctx.service
    const {in: $in, gt: $gt} = this.app.Sequelize.Op
    let hexAddresses = rawAddresses.filter(address => address.type === Address.PAY_TO_PUBLIC_KEY_HASH).map(address => address.data)
    let [
      {totalReceived, totalSent},
      unconfirmed,
      staking,
      mature,
      wrc20Balances,
      wrc721Balances,
      ranking,
      blocksMined,
      transactionCount,
      {first: firstTransaction, last: lastTransaction}
    ] = await Promise.all([
      this.getIndexedSummary(addressIds).then(summary => summary || balanceService.getTotalBalanceChanges(addressIds)),
      balanceService.getUnconfirmedBalance(addressIds),
      balanceService.getStakingBalance(addressIds),
      balanceService.getMatureBalance(p2pkhAddressIds),
      process.env.DWE_PRIVATE_DEPLOYMENT === '1' ? [] : wrc20Service.getAllWRC20Balances(hexAddresses),
      process.env.DWE_PRIVATE_DEPLOYMENT === '1' ? [] : wrc721Service.getAllWRC721Balances(hexAddresses),
      balanceService.getBalanceRanking(addressIds),
      Block.count({where: {minerId: {[$in]: p2pkhAddressIds}, height: {[$gt]: 0}}, transaction: this.ctx.state.transaction}),
      this.ctx.service.addressHistory?.enabled()
        ? this.ctx.service.addressHistory.page(false,{from:0,pagination:{limit:0,offset:0}}).then(page=>page.totalCount)
        : this.getAddressTransactionCount(addressIds, rawAddresses),
      this.getIndexedSummary(addressIds).then(summary => summary || this.getFirstAndLastTransactions(addressIds))
    ])
    return {
      balance: totalReceived - totalSent,
      totalReceived,
      totalSent,
      unconfirmed,
      staking,
      mature,
      wrc20Balances,
      wrc721Balances,
      ranking,
      transactionCount,
      blocksMined,
      firstTransaction,
      lastTransaction
    }
  }

  // Totals, first and last transaction of one address from the indexer's
  // address_summary, or null when it is not available or not up to date for
  // this address (statistics lagging the tip, several addresses at once).
  // {totalReceived, totalSent, first, last, transactionCount}
  getIndexedSummary(addressIds) {
    if (!this.ctx.state.indexedAddressSummary) {
      this.ctx.state.indexedAddressSummary = this.loadIndexedSummary(addressIds)
    }
    return this.ctx.state.indexedAddressSummary
  }

  async loadIndexedSummary(addressIds) {
    const {schema} = this.ctx.service
    if (addressIds.length !== 1 || !await schema.has('address_summary')) {
      return null
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let processed = await schema.processedHeight()
    if (processed < 0) {
      return null
    }
    let [[summary], [newer]] = await Promise.all([
      db.query(sql`
        SELECT
          transaction_count AS transactionCount, total_received AS totalReceived, total_sent AS totalSent,
          first_height AS firstHeight, first_index_in_block AS firstIndex,
          last_height AS lastHeight, last_index_in_block AS lastIndex
        FROM address_summary WHERE address_id = ${addressIds[0]}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction}),
      // balance changes the statistics service has not seen yet (newer
      // blocks or the mempool, which the existing totals include)
      db.query(sql`
        SELECT 1 AS found FROM balance_change
        WHERE address_id = ${addressIds[0]} AND block_height > ${processed}
        LIMIT 1
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    ])
    if (newer) {
      return null
    }
    if (!summary) {
      return {totalReceived: 0n, totalSent: 0n, first: null, last: null, transactionCount: 0}
    }
    let describe = async (height, index) => {
      let [row] = await db.query(sql`
        SELECT tx.id AS id, header.timestamp AS timestamp FROM transaction tx
        LEFT JOIN header ON header.height = tx.block_height
        WHERE tx.block_height = ${height} AND tx.index_in_block = ${index}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      return row ? {id: row.id.toString('hex'), blockHeight: height, timestamp: row.timestamp} : null
    }
    let [first, last] = await Promise.all([
      describe(summary.firstHeight, summary.firstIndex),
      describe(summary.lastHeight, summary.lastIndex)
    ])
    return {
      totalReceived: BigInt(summary.totalReceived),
      totalSent: BigInt(summary.totalSent),
      first,
      last,
      transactionCount: summary.transactionCount
    }
  }

  // First and latest confirmed transactions that changed the coin balance
  // (token-only transfers are not considered): {id, blockHeight, timestamp}
  async getFirstAndLastTransactions(addressIds) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let ids = addressIds.slice(0, 20)
    let find = async (addressId, order) => {
      let [item] = await db.query(sql`
        SELECT transaction_id AS _id, block_height AS blockHeight, index_in_block AS indexInBlock FROM balance_change
        WHERE address_id = ${addressId} AND block_height < ${0xffffffff}
        ORDER BY block_height ${{raw: order}}, index_in_block ${{raw: order}}, transaction_id ${{raw: order}}
        LIMIT 1
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      return item
    }
    let key = item => [item.blockHeight, item.indexInBlock]
    let pick = (list, sign) => list.filter(Boolean).sort((x, y) => {
      let [a, b] = [key(x), key(y)]
      return sign * (a[0] - b[0] || a[1] - b[1])
    })[0]
    let [firsts, lasts] = await Promise.all([
      Promise.all(ids.map(id => find(id, 'ASC'))),
      Promise.all(ids.map(id => find(id, 'DESC')))
    ])
    let describe = async item => {
      if (!item) return null
      let [row] = await db.query(sql`
        SELECT tx.id AS id, header.timestamp AS timestamp FROM transaction tx
        LEFT JOIN header ON header.height = tx.block_height
        WHERE tx._id = ${item._id}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      return row ? {id: row.id.toString('hex'), blockHeight: item.blockHeight, timestamp: row.timestamp} : null
    }
    let [first, last] = await Promise.all([describe(pick(firsts, 1)), describe(pick(lasts, -1))])
    return {first, last}
  }

  async getAddressTransactionCount(addressIds, rawAddresses) {
    const {Address: RawAddress, Solidity} = this.app.chainlib.lib
    const TransferABI = Solidity.wrc20ABIs.find(abi => abi.name === 'Transfer')
    const db = this.ctx.model
    const {Address} = db
    const {sql} = this.ctx.helper
    let topics = rawAddresses
      .filter(address => address.type === RawAddress.PAY_TO_PUBLIC_KEY_HASH)
      .map(address => Buffer.concat([Buffer.alloc(12), address.data]))
    // The native ledger is unique on (transaction_id, address_id). For one
    // indexed P2PKH address count its covering index directly, then count only
    // distinct contract transactions absent from that same filtered ledger.
    // This is the same set cardinality as the UNION below, without materializing
    // millions of native transaction IDs. One statement preserves snapshot
    // consistency, including pending/genesis rows when the filter includes them.
    if (require('../lib/ordinary-network').native(this.app.chain.name) &&
        addressIds.length === 1 && rawAddresses.length === 1 &&
        rawAddresses[0].type === RawAddress.PAY_TO_PUBLIC_KEY_HASH) {
      const aid = addressIds[0]
      const raw = rawAddresses[0]
      const [{count}] = await db.query(sql`
        SELECT /*+ MAX_EXECUTION_TIME(10000) */
          (SELECT COUNT(*) FROM balance_change
            WHERE address_id = ${aid} AND ${this.ctx.service.block.getRawBlockFilter()})
          + (SELECT COUNT(*) FROM (
            SELECT transaction_id FROM evm_receipt
              WHERE sender_type = ${Address.parseType(raw.type)} AND sender_data = ${raw.data}
                AND ${this.ctx.service.block.getRawBlockFilter()}
            UNION
            SELECT receipt.transaction_id FROM evm_receipt receipt, evm_receipt_log log, contract
              WHERE receipt._id = log.receipt_id
                AND ${this.ctx.service.block.getRawBlockFilter('receipt.block_height')}
                AND contract.address = log.address AND contract.type IN ('wrc20', 'wrc721')
                AND log.topic1 = ${TransferABI.id}
                AND (log.topic2 IN ${topics} OR log.topic3 IN ${topics})
                AND (
                  (contract.type = 'wrc20' AND log.topic3 IS NOT NULL AND log.topic4 IS NULL)
                  OR (contract.type = 'wrc721' AND log.topic4 IS NOT NULL)
                )
          ) e LEFT JOIN balance_change c ON c.transaction_id = e.transaction_id
            AND c.address_id = ${aid} AND ${this.ctx.service.block.getRawBlockFilter('c.block_height')}
          WHERE c.transaction_id IS NULL) AS count
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      const total = Number(count)
      this.ctx.assert(Number.isSafeInteger(total) && total >= 0 && count != null,
        503, 'Invalid address transaction count')
      return total
    }
    let [{count}] = await db.query(sql`
      SELECT COUNT(*) AS count FROM (
        SELECT transaction_id FROM balance_change
        WHERE address_id IN ${addressIds} AND ${this.ctx.service.block.getRawBlockFilter()}
        UNION
        SELECT transaction_id FROM evm_receipt
        WHERE (sender_type, sender_data) IN ${rawAddresses.map(address => [Address.parseType(address.type), address.data])}
          AND ${this.ctx.service.block.getRawBlockFilter()}
        UNION
        SELECT receipt.transaction_id AS transaction_id FROM evm_receipt receipt, evm_receipt_log log, contract
        WHERE receipt._id = log.receipt_id
          AND ${this.ctx.service.block.getRawBlockFilter('receipt.block_height')}
          AND contract.address = log.address AND contract.type IN ('wrc20', 'wrc721')
          AND log.topic1 = ${TransferABI.id}
          AND (log.topic2 IN ${topics} OR log.topic3 IN ${topics})
          AND (
            (contract.type = 'wrc20' AND log.topic3 IS NOT NULL AND log.topic4 IS NULL)
            OR (contract.type = 'wrc721' AND log.topic4 IS NOT NULL)
          )
      ) list
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return count
  }

  // Single P2PKH address, default history range: count the indexed native
  // ledger plus distinct EVM-only transactions, then merge bounded prefixes.
  // Filtered ranges and other address types retain their existing semantics.
  async liveAddressTransactions(addressIds, rawAddresses) {
    const {ctx} = this
    const {Address: RawAddress, Solidity} = this.app.chainlib.lib
    if (!require('../lib/ordinary-network').native(this.app.chain.name) ||
        addressIds.length !== 1 || rawAddresses.length !== 1 ||
        rawAddresses[0].type !== RawAddress.PAY_TO_PUBLIC_KEY_HASH ||
        ctx.state.fromBlock !== 1 || ctx.state.toBlock != null) return null
    const {limit, offset, reversed = true} = ctx.state.pagination
    ctx.assert(Number.isSafeInteger(limit) && limit >= 1 && limit <= 100 &&
      Number.isSafeInteger(offset) && offset >= 0 && offset <= 100000, 400, 'Invalid pagination')
    const db = ctx.model, E = require('../lib/token-evidence')
    const aid = addressIds[0], raw = rawAddresses[0]
    const data = raw.data, topic = Buffer.concat([Buffer.alloc(12), data])
    const transfer = Solidity.wrc20ABIs.find(abi => abi.name === 'Transfer').id
    const senderType = db.Address.parseType(raw.type)
    const order = reversed ? 'DESC' : 'ASC'
    const sort = ` ORDER BY block_height ${order},index_in_block ${order},_id ${order}`
    const native = 'SELECT block_height,index_in_block,transaction_id AS _id FROM balance_change WHERE address_id=? AND block_height>=1'
    const sender = 'SELECT DISTINCT block_height,index_in_block,transaction_id AS _id FROM evm_receipt WHERE sender_type=? AND sender_data=? AND block_height>=1'
    const events = `SELECT DISTINCT receipt.block_height,receipt.index_in_block,receipt.transaction_id AS _id
      FROM evm_receipt receipt JOIN evm_receipt_log log ON receipt._id=log.receipt_id JOIN contract ON contract.address=log.address
      WHERE receipt.block_height>=1 AND contract.type IN ('wrc20','wrc721') AND log.topic1=? AND (log.topic2=? OR log.topic3=?)
      AND ((contract.type='wrc20' AND log.topic3 IS NOT NULL AND log.topic4 IS NULL) OR (contract.type='wrc721' AND log.topic4 IS NOT NULL))`
    try {
      return await db.transaction({isolationLevel:'REPEATABLE READ',readOnly:true},async tx => {
        const t = await E.nativeTip(db,tx,this.app.chain)
        ctx.assert(t,503,'Canonical indexed checkpoint unavailable')
        const q = (sql,args=[]) => E.select(db,sql,args,tx)
        const st = await ctx.service.balance.nativeHistoryState(q,Number(t.height),'_id',aid)
        ctx.assert(st,503,'Indexed address summary unavailable')
        const pending = await st.sum(0xffffffff,0xffffffff)
        const ahead = await st.sum(st.height+1,0xfffffffe)
        ctx.assert(ahead.count===0,503,'Address changes ahead of indexed checkpoint')
        const [extra] = await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ CAST(COUNT(DISTINCT e._id) AS CHAR) count
          FROM (${sender} UNION ${events}) e LEFT JOIN balance_change c ON c.transaction_id=e._id AND c.address_id=? AND c.block_height>=1
          WHERE c.transaction_id IS NULL`,[senderType,data,transfer,topic,topic,aid])
        const nativeCount = st.count-st.genesis.count+pending.count, extraCount=Number(extra.count)
        const totalCount=nativeCount+extraCount
        ctx.assert([nativeCount,extraCount,totalCount].every(n=>Number.isSafeInteger(n)&&n>=0),503,'Invalid address transaction count')
        if(offset>=totalCount)return {totalCount,transactions:[]}
        const k=offset+limit
        // A transaction in the first k distinct items of the union must be
        // in the first k distinct items of at least one constituent stream.
        const union=[native,sender,events].map(s=>`(${s}${sort} LIMIT ?)`).join(' UNION ')
        const rows=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ tx.id AS id FROM
          (SELECT _id,block_height,index_in_block FROM (${union}) u${sort} LIMIT ? OFFSET ?) p
          JOIN \`transaction\` tx ON tx._id=p._id ORDER BY p.block_height ${order},p.index_in_block ${order},p._id ${order}`,
          [aid,k,senderType,data,k,transfer,topic,topic,k,limit,offset])
        ctx.assert(rows.length===Math.min(limit,totalCount-offset)&&rows.every(r=>Buffer.isBuffer(r.id)&&r.id.length===32)&&new Set(rows.map(r=>r.id.toString('hex'))).size===rows.length,503,'Incomplete address transaction page')
        return {totalCount,transactions:rows.map(r=>r.id)}
      })
    } catch(e) {
      if(e.original?.errno===3024||e.parent?.errno===3024)ctx.throw(503,'Address transaction query exceeded safe budget')
      throw e
    }
  }

  async getAddressTransactions(addressIds, rawAddresses) {
    const live = await this.liveAddressTransactions(addressIds, rawAddresses)
    if (live !== null) return live
    const {Address: RawAddress, Solidity} = this.app.chainlib.lib
    const TransferABI = Solidity.wrc20ABIs.find(abi => abi.name === 'Transfer')
    const db = this.ctx.model
    const {Address} = db
    const {sql} = this.ctx.helper
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'
    let topics = rawAddresses
      .filter(address => address.type === RawAddress.PAY_TO_PUBLIC_KEY_HASH)
      .map(address => Buffer.concat([Buffer.alloc(12), address.data]))
    let totalCount = await this.getAddressTransactionCount(addressIds, rawAddresses)
    let transactions = (await db.query(sql`
      SELECT tx.id AS id FROM (
        SELECT _id FROM (
          SELECT block_height, index_in_block, transaction_id AS _id FROM balance_change
          WHERE address_id IN ${addressIds} AND ${this.ctx.service.block.getRawBlockFilter()}
          UNION
          SELECT block_height, index_in_block, transaction_id AS _id
          FROM evm_receipt
          WHERE (sender_type, sender_data) IN ${rawAddresses.map(address => [Address.parseType(address.type), address.data])}
            AND ${this.ctx.service.block.getRawBlockFilter()}
          UNION
          SELECT receipt.block_height AS block_height, receipt.index_in_block AS index_in_block, receipt.transaction_id AS _id
          FROM evm_receipt receipt, evm_receipt_log log, contract
          WHERE receipt._id = log.receipt_id
            AND ${this.ctx.service.block.getRawBlockFilter('receipt.block_height')}
            AND contract.address = log.address AND contract.type IN ('wrc20', 'wrc721')
            AND log.topic1 = ${TransferABI.id}
            AND (log.topic2 IN ${topics} OR log.topic3 IN ${topics})
            AND (
              (contract.type = 'wrc20' AND log.topic3 IS NOT NULL AND log.topic4 IS NULL)
              OR (contract.type = 'wrc721' AND log.topic4 IS NOT NULL)
            )
        ) list
        ORDER BY block_height ${{raw: order}}, index_in_block ${{raw: order}}, _id ${{raw: order}}
        LIMIT ${offset}, ${limit}
      ) list, transaction tx
      WHERE tx._id = list._id
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})).map(({id}) => id)
    return {totalCount, transactions}
  }

  async getAddressBasicTransactionCount(addressIds) {
    const {BalanceChange} = this.ctx.model
    const {in: $in} = this.app.Sequelize.Op
    return await BalanceChange.count({
      where: {
        ...this.ctx.service.block.getBlockFilter(),
        addressId: {[$in]: addressIds}
      },
      distinct: true,
      col: 'transactionId',
      transaction: this.ctx.transaction
    })
  }

  async getAddressBasicTransactions(addressIds) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'
    let totalCount = await this.getAddressBasicTransactionCount(addressIds)
    let transactionIds = []
    if (addressIds.length === 1) {
      transactionIds = (await db.query(sql`
        SELECT transaction_id AS _id
        FROM balance_change
        WHERE address_id = ${addressIds[0]} AND ${this.ctx.service.block.getRawBlockFilter()}
        ORDER BY block_height ${{raw: order}}, index_in_block ${{raw: order}}, transaction_id ${{raw: order}}
        LIMIT ${offset}, ${limit}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})).map(({_id}) => _id)
    } else {
      transactionIds = (await db.query(sql`
        SELECT _id FROM (
          SELECT MIN(block_height) AS block_height, MIN(index_in_block) AS index_in_block, transaction_id AS _id
          FROM balance_change
          WHERE address_id IN ${addressIds} AND ${this.ctx.service.block.getRawBlockFilter()}
          GROUP BY _id
        ) list
        ORDER BY block_height ${{raw: order}}, index_in_block ${{raw: order}}, _id ${{raw: order}}
        LIMIT ${offset}, ${limit}
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})).map(({_id}) => _id)
    }

    let transactions = await Promise.all(transactionIds.map(async transactionId => {
      let transaction = await this.ctx.service.transaction.getBasicTransaction(transactionId, addressIds)
      return Object.assign(transaction, {
        confirmations: transaction.blockHeight == null ? 0 : this.app.blockchainInfo.tip.height - transaction.blockHeight + 1
      })
    }))
    return {totalCount, transactions}
  }

  async getAddressContractTransactionCount(rawAddresses, contract) {
    const db = this.ctx.model
    const {Address} = db
    const {sql} = this.ctx.helper
    let contractFilter = 'TRUE'
    if (contract) {
      contractFilter = sql`contract_address = ${contract.contractAddress}`
    }
    let [{count}] = await db.query(sql`
      SELECT COUNT(DISTINCT(_id)) AS count FROM evm_receipt
      WHERE (sender_type, sender_data) IN ${rawAddresses.map(address => [Address.parseType(address.type), address.data])}
        AND ${this.ctx.service.block.getRawBlockFilter()} AND ${{raw: contractFilter}}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return count
  }

  async getAddressContractTransactions(rawAddresses, contract) {
    console.log(rawAddresses, contract)
    const db = this.ctx.model
    const {Address} = db
    const {sql} = this.ctx.helper
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'
    let contractFilter = 'TRUE'
    if (contract) {
      contractFilter = sql`contract_address = ${contract.contractAddress}`
    }
    let totalCount = await this.getAddressContractTransactionCount(rawAddresses, contract)
    let receiptIds = (await db.query(sql`
      SELECT _id FROM evm_receipt
      WHERE (sender_type, sender_data) IN ${rawAddresses.map(address => [Address.parseType(address.type), address.data])}
        AND ${this.ctx.service.block.getRawBlockFilter()} AND ${{raw: contractFilter}}
      ORDER BY block_height ${{raw: order}}, index_in_block ${{raw: order}}, transaction_id ${{raw: order}}, output_index ${{raw: order}}
      LIMIT ${offset}, ${limit}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})).map(({_id}) => _id)
    let transactions = await Promise.all(receiptIds.map(async receiptId => {
      let transaction = await this.ctx.service.transaction.getContractTransaction(receiptId)
      return Object.assign(transaction, {
        confirmations: transaction.blockHeight == null ? 0 : this.app.blockchainInfo.tip.height - transaction.blockHeight + 1
      })
    }))
    return {totalCount, transactions}
  }

  async getAddressWRC20TokenTransactionCount(rawAddresses, token) {
    const {Address, Solidity} = this.app.chainlib.lib
    const TransferABI = Solidity.wrc20ABIs.find(abi => abi.name === 'Transfer')
    const {EvmReceiptLog: EVMReceiptLog} = this.ctx.model
    const {or: $or, in: $in} = this.app.Sequelize.Op
    let topicAddresses = rawAddresses
      .filter(address => address.type === Address.PAY_TO_PUBLIC_KEY_HASH)
      .map(address => Buffer.concat([Buffer.alloc(12), address.data]))
    return await EVMReceiptLog.count({
      where: {
        address: token.contractAddress,
        topic1: TransferABI.id,
        [$or]: [
          {topic2: {[$in]: topicAddresses}},
          {topic3: {[$in]: topicAddresses}}
        ]
      },
      transaction: this.ctx.state.transaction
    })
  }

  async getAddressWRC20TokenTransactions(rawAddresses, token) {
    const {Address, Solidity} = this.app.chainlib.lib
    const TransferABI = Solidity.wrc20ABIs.find(abi => abi.name === 'Transfer')
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'
    let topicAddresses = rawAddresses
      .filter(address => address.type === Address.PAY_TO_PUBLIC_KEY_HASH)
      .map(address => Buffer.concat([Buffer.alloc(12), address.data]))
    let totalCount = await this.getAddressWRC20TokenTransactionCount(rawAddresses, token)
    let transactions = await db.query(sql`
      SELECT
        transaction.id AS transactionId,
        receipt.output_index AS outputIndex,
        header.height AS blockHeight,
        header.hash AS blockHash,
        header.timestamp AS timestamp,
        log.topic2 AS topic2,
        log.topic3 AS topic3,
        log.data AS data
      FROM (
        SELECT _id FROM evm_receipt_log
        WHERE address = ${token.contractAddress} AND topic1 = ${TransferABI.id}
          AND ((topic2 IN ${topicAddresses}) OR (topic3 IN ${topicAddresses}))
        ORDER BY _id ${{raw: order}}
        LIMIT ${offset}, ${limit}
      ) list
      INNER JOIN evm_receipt_log log USING (_id)
      INNER JOIN evm_receipt receipt ON receipt._id = log.receipt_id
      INNER JOIN header ON header.height = receipt.block_height
      INNER JOIN transaction ON transaction._id = receipt.transaction_id
      INNER JOIN wrc20 ON wrc20.contract_address = log.address
      ORDER BY list._id ${{raw: order}}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})

    let addresses = await this.ctx.service.contract.transformHexAddresses(
      transactions.map(transaction => [transaction.topic2.slice(12), transaction.topic3.slice(12)]).flat()
    )
    return {
      totalCount,
      transactions: transactions.map((transaction, index) => {
        let from = addresses[index * 2]
        let to = addresses[index * 2 + 1]
        let fromAddress = rawAddresses.find(address => Buffer.compare(address.data, transaction.topic2.slice(12)) === 0)
        if (fromAddress) {
          from = fromAddress.toString()
        }
        let toAddress = rawAddresses.find(address => Buffer.compare(address.data, transaction.topic3.slice(12)) === 0)
        if (toAddress) {
          to = toAddress.toString()
        }
        let value = BigInt(`0x${transaction.data.toString('hex')}`)
        return {
          transactionId: transaction.transactionId,
          outputIndex: transaction.outputIndex,
          blockHeight: transaction.blockHeight,
          blockHash: transaction.blockHash,
          timestamp: transaction.timestamp,
          confirmations: this.app.blockchainInfo.tip.height - transaction.blockHeight + 1,
          ...from && typeof from === 'object' ? {from: from.hex.toString('hex'), fromHex: from.hex} : {from},
          ...to && typeof to === 'object' ? {to: to.hex.toString('hex'), toHex: to.hex} : {to},
          value,
          amount: BigInt(Boolean(toAddress) - Boolean(fromAddress)) * value
        }
      })
    }
  }

  async getAddressWRC20TokenMempoolTransactions(rawAddresses, token) {
    const {Address: RawAddress, OutputScript, Solidity} = this.app.chainlib.lib
    const transferABI = Solidity.wrc20ABIs.find(abi => abi.name === 'transfer')
    const {Address, Transaction, TransactionOutput, Contract, EvmReceipt: EVMReceipt, where, col} = this.ctx.model
    let hexAddresses = rawAddresses
      .filter(address => address.type === RawAddress.PAY_TO_PUBLIC_KEY_HASH)
      .map(address => address.data)
    let transactions = await EVMReceipt.findAll({
      where: {blockHeight: 0xffffffff},
      attributes: ['outputIndex', 'senderData'],
      include: [
        {
          model: Transaction,
          as: 'transaction',
          required: true,
          attributes: ['id']
        },
        {
          model: TransactionOutput,
          as: 'output',
          on: {
            transactionId: where(col('output.transaction_id'), '=', col('evm_receipt.transaction_id')),
            outputIndex: where(col('output.output_index'), '=', col('evm_receipt.output_index'))
          },
          required: true,
          attributes: ['scriptPubKey'],
          include: [{
            model: Address,
            as: 'address',
            required: true,
            attributes: [],
            include: [{
              model: Contract,
              as: 'contract',
              required: true,
              where: {address: token.contractAddress, type: 'wrc20'},
              attributes: []
            }]
          }]
        },
      ],
      transaction: this.ctx.state.transaction
    })

    transactions = transactions.filter(transaction => {
      let scriptPubKey = OutputScript.fromBuffer(transaction.output.scriptPubKey)
      if (![OutputScript.EVM_CONTRACT_CALL, OutputScript.EVM_CONTRACT_CALL_SENDER].includes(scriptPubKey.type)) {
        return false
      }
      let byteCode = scriptPubKey.byteCode
      if (byteCode.length !== 68
        || Buffer.compare(byteCode.slice(0, 4), transferABI.id) !== 0
        || Buffer.compare(byteCode.slice(4, 16), Buffer.alloc(12)) !== 0
      ) {
        console.log(byteCode.length, byteCode.slice(4, 16).toString('hex'))
        return false
      }
      let from = transaction.senderData
      let to = byteCode.slice(16, 36)
      let isFrom = hexAddresses.some(address => Buffer.compare(address, from) === 0)
      let isTo = hexAddresses.some(address => Buffer.compare(address, to) === 0)
      return isFrom || isTo
    })
    return await Promise.all(transactions.map(async transaction => {
      let scriptPubKey = OutputScript.fromBuffer(transaction.output.scriptPubKey)
      let byteCode = scriptPubKey.byteCode
      let from = transaction.senderData
      let to = byteCode.slice(16, 36)
      let value = BigInt(`0x${byteCode.slice(36).toString('hex')}`)
      let isFrom = hexAddresses.some(address => Buffer.compare(address, from) === 0)
      let isTo = hexAddresses.some(address => Buffer.compare(address, to) === 0)
      let addresses = await this.ctx.service.contract.transformHexAddresses([from, to])
      return {
        transactionId: transaction.transaction.id,
        outputIndex: transaction.outputIndex,
        ...from && typeof addresses[0] === 'object' ? {from: addresses[0].hex.toString('hex'), fromHex: addresses[0].hex} : {from: addresses[0]},
        ...to && typeof addresses[1] === 'object' ? {to: addresses[1].hex.toString('hex'), toHex: addresses[1].hex} : {to: addresses[1]},
        value,
        amount: BigInt(isTo - isFrom) * value
      }
    }))
  }

  // Use the existing address/unspent-output composite index before joining tx metadata.
  // Preserve the complete legacy UTXO array, including indexed mempool outputs.
  async indexedUTXO(ids, blockHeight, maturity) {
    if (!ids.length) return []
    const {ctx} = this, db = ctx.model
    ctx.assert(ids.every(id => /^(0|[1-9][0-9]*)$/.test(String(id))), 500, 'Invalid indexed address id')
    const rows = await db.query(`SELECT /*+ MAX_EXECUTION_TIME(8000) */
      t.id transactionId,o.output_index outputIndex,o.scriptpubkey scriptPubKey,
      a.string address,CAST(o.value AS CHAR) value,o.is_stake isStake,o.block_height blockHeight
      FROM transaction_output o FORCE INDEX (address)
      STRAIGHT_JOIN \`transaction\` t ON t._id=o.transaction_id
      STRAIGHT_JOIN address a ON a._id=o.address_id
      WHERE o.address_id IN (${ids.map(() => '?').join(',')}) AND o.input_height IS NULL AND o.block_height>0`,
      {replacements: ids, type: db.QueryTypes.SELECT, transaction: ctx.state.transaction})
    return rows.map(r => {
      const h = Number(r.blockHeight), i = Number(r.outputIndex), stake = Number(r.isStake)
      ctx.assert(Buffer.isBuffer(r.transactionId) && r.transactionId.length===32 && Buffer.isBuffer(r.scriptPubKey) &&
        Number.isSafeInteger(h) && h>0 && h<=0xffffffff && Number.isSafeInteger(i) && i>=0 &&
        (stake===0 || stake===1) && typeof r.address==='string' && /^-?[0-9]+$/.test(r.value),500,'Invalid indexed output')
      return {transactionId:r.transactionId,outputIndex:i,scriptPubKey:r.scriptPubKey,address:r.address,
        value:BigInt(r.value),isStake:Boolean(stake),blockHeight:h,
        isImmature:maturity==null || h===0xffffffff || h>blockHeight ? null : Boolean(stake && blockHeight-h+1<=maturity),
        confirmations:h===0xffffffff ? 0 : blockHeight-h+1}
    })
  }

  async getUTXO(ids) {
    const {Address, Transaction, TransactionOutput} = this.ctx.model
    const {in: $in, gt: $gt} = this.app.Sequelize.Op
    const blockHeight = this.app.blockchainInfo.tip.height
    const maturity = await this.ctx.service.balance.getGeneratedOutputMaturity()
    if (require('../lib/ordinary-network').native(this.app.chain.name)) {
      try { return await this.indexedUTXO(ids, blockHeight, maturity) }
      catch (e) {
        if (e.original?.errno === 3024 || e.parent?.errno === 3024) this.ctx.throw(503, 'Unspent output query exceeded safe budget')
        throw e
      }
    }
    let utxos = await TransactionOutput.findAll({
      where: {
        addressId: {[$in]: ids},
        blockHeight: {[$gt]: 0},
        inputHeight: null
      },
      attributes: ['transactionId', 'outputIndex', 'blockHeight', 'scriptPubKey', 'value', 'isStake'],
      include: [
        {
          model: Transaction,
          as: 'outputTransaction',
          required: true,
          attributes: ['id']
        },
        {
          model: Address,
          as: 'address',
          required: true,
          attributes: ['string']
        }
      ],
      transaction: this.ctx.state.transaction
    })
    return utxos.map(utxo => ({
      transactionId: utxo.outputTransaction.id,
      outputIndex: utxo.outputIndex,
      scriptPubKey: utxo.scriptPubKey,
      address: utxo.address.string,
      value: utxo.value,
      isStake: utxo.isStake,
      isImmature: maturity == null || utxo.blockHeight === 0xffffffff ||
        utxo.blockHeight < 1 || utxo.blockHeight > blockHeight ? null :
        Boolean(utxo.isStake && blockHeight - utxo.blockHeight + 1 <= maturity),
      blockHeight: utxo.blockHeight,
      confirmations: utxo.blockHeight === 0xffffffff ? 0 : blockHeight - utxo.blockHeight + 1
    }))
  }
}

module.exports = AddressService
