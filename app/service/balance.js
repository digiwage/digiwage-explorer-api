const {Service} = require('egg')

class BalanceService extends Service {
  async getBalance(ids) {
    const {TransactionOutput} = this.ctx.model
    const {in: $in, gt: $gt} = this.app.Sequelize.Op
    let result = await TransactionOutput.aggregate('value', 'SUM', {
      where: {
        addressId: {[$in]: ids},
        blockHeight: {[$gt]: 0},
        inputId: 0
      },
      transaction: this.ctx.state.transaction
    })
    return BigInt(result || 0)
  }

  async getTotalBalanceChanges(ids) {
    if (ids.length === 0) {
      return {totalReceived: 0n, totalSent: 0n}
    }

    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let totalReceived
    let totalSent
    if (ids.length === 1) {
      let [result] = await db.query(sql`
        SELECT
          SUM(CAST(GREATEST(value, 0) AS DECIMAL(24))) AS totalReceived,
          SUM(CAST(GREATEST(-value, 0) AS DECIMAL(24))) AS totalSent
        FROM balance_change WHERE address_id = ${ids[0]} AND block_height > 0
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      totalReceived = result.totalReceived == null ? 0n : BigInt(result.totalReceived)
      totalSent = result.totalSent == null ? 0n : BigInt(result.totalSent)
    } else {
      let [result] = await db.query(sql`
        SELECT
          SUM(CAST(GREATEST(value, 0) AS DECIMAL(24))) AS totalReceived,
          SUM(CAST(GREATEST(-value, 0) AS DECIMAL(24))) AS totalSent
        FROM (
          SELECT SUM(value) AS value FROM balance_change
          WHERE address_id IN ${ids} AND block_height > 0
          GROUP BY transaction_id
        ) AS temp
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      totalReceived = result.totalReceived == null ? 0n : BigInt(result.totalReceived)
      totalSent = result.totalSent == null ? 0n : BigInt(result.totalSent)
    }
    return {totalReceived, totalSent}
  }

  async getUnconfirmedBalance(ids) {
    const {TransactionOutput} = this.ctx.model
    const {in: $in} = this.app.Sequelize.Op
    let result = await TransactionOutput.aggregate('value', 'SUM', {
      where: {
        addressId: {[$in]: ids},
        blockHeight: 0xffffffff,
        inputHeight: null
      },
      transaction: this.ctx.state.transaction
    })
    return BigInt(result || 0)
  }

  // The two DigiWage networks have different generated-output maturity.
  // The historical test network shares the mainnet genesis, so require the
  // accepted mainnet fork anchor as well. Leave other networks unchanged.
  getGeneratedOutputMaturity() {
    if (!this.ctx.state.generatedOutputMaturity) {
      const db = this.ctx.model
      this.ctx.state.generatedOutputMaturity = db.query(`
        SELECT height, LOWER(HEX(hash)) AS hash FROM header
        WHERE height IN (0, 3580000)
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction}).then(rows => {
        const hashes = new Map(rows.map(row => [Number(row.height), row.hash]))
        if (hashes.get(0) === '000009f854e700ab62642c7d3e94be65a1d8c112384f5edfb4b2b3fa3fecaef6' &&
            hashes.get(3580000) === '7a13972e703bfb62607da96e12793e7e328e6b36c4a9adac86da407d6cf7aa80') return 100
        if (hashes.get(0) === '000009c2139d4224dcf7e8c8bfd4199a6ab46f29645587d718a19c1bde7e76fc') return 10
        return null
      })
    }
    return this.ctx.state.generatedOutputMaturity
  }

  async getStakingBalance(ids) {
    if (!ids.length) return 0n
    const {TransactionOutput} = this.ctx.model
    const {in: $in, gt: $gt, between: $between} = this.app.Sequelize.Op
    const tip = this.app.blockchainInfo.tip.height
    const maturity = await this.getGeneratedOutputMaturity()
    if (!Number.isSafeInteger(tip) || tip < 0 || tip >= 0xffffffff) throw new Error('Invalid blockchain tip')
    // Wallet maturity: generated outputs remain immature through M confirmations.
    // This is not the 600-block minimum staking input depth.
    const blockHeight = maturity == null ? {[$gt]: tip - 500} : {[$between]: [Math.max(1, tip - maturity + 1), tip]}
    if (maturity != null && tip === 0) return 0n
    let result = await TransactionOutput.aggregate('value', 'SUM', {
      where: {
        addressId: {[$in]: ids},
        blockHeight,
        inputHeight: null,
        isStake: true
      },
      transaction: this.ctx.state.transaction
    })
    return BigInt(result || 0)
  }

  async getMatureBalance(ids) {
    if (!ids.length) return 0n
    const {TransactionOutput} = this.ctx.model
    const {in: $in, between: $between, lte: $lte, or: $or} = this.app.Sequelize.Op
    const tip = this.app.blockchainInfo.tip.height
    const maturity = await this.getGeneratedOutputMaturity()
    if (!Number.isSafeInteger(tip) || tip < 0 || tip >= 0xffffffff) throw new Error('Invalid blockchain tip')
    if (tip === 0) return 0n
    const where = {
      addressId: {[$in]: ids},
      blockHeight: {[$between]: [1, maturity == null ? tip - 500 : tip]},
      inputHeight: null
    }
    if (maturity != null) {
      // Regular confirmed outputs do not have a generated-output maturity delay.
      // Preserve the endpoint's P2PKH scope and exclude outputs spent in the
      // indexed mempool. This is not a wallet spendability guarantee.
      where[$or] = [{isStake: false}, {isStake: true, blockHeight: {[$lte]: tip - maturity}}]
    }
    let result = await TransactionOutput.aggregate('value', 'SUM', {
      where,
      transaction: this.ctx.state.transaction
    })
    return BigInt(result || 0)
  }

  async getBalanceHistory(ids, {nonZero = false} = {}) {
    if (ids.length === 0) {
      return []
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    const {Header, Transaction, BalanceChange} = db
    const {in: $in, ne: $ne, gt: $gt} = this.app.Sequelize.Op
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'

    let totalCount
    let transactionIds
    let list
    if (ids.length === 1) {
      let valueFilter = nonZero ? {value: {[$ne]: 0}} : {}
      totalCount = await BalanceChange.count({
        where: {
          addressId: ids[0],
          blockHeight: {[$gt]: 0},
          ...valueFilter
        },
        distinct: true,
        col: 'transactionId',
        transaction: this.ctx.state.transaction
      })
      if (totalCount === 0) {
        return {totalCount: 0, transactions: []}
      }
      transactionIds = (await BalanceChange.findAll({
        where: {addressId: ids[0], ...valueFilter},
        attributes: ['transactionId'],
        order: [['blockHeight', order], ['indexInBlock', order], ['transactionId', order]],
        limit,
        offset,
        transaction: this.ctx.state.transaction
      })).map(({transactionId}) => transactionId)
      list = await BalanceChange.findAll({
        where: {transactionId: {[$in]: transactionIds}, addressId: ids[0]},
        attributes: ['transactionId', 'blockHeight', 'indexInBlock', 'value'],
        include: [
          {
            model: Header,
            as: 'header',
            required: false,
            attributes: ['hash', 'timestamp']
          },
          {
            model: Transaction,
            as: 'transaction',
            required: true,
            attributes: ['id']
          }
        ],
        order: [['blockHeight', order], ['indexInBlock', order], ['transactionId', order]],
        transaction: this.ctx.state.transaction
      })
    } else {
      let havingFilter = nonZero ? 'SUM(value) != 0' : null
      if (havingFilter) {
        let [{count}] = await db.query(sql`
          SELECT COUNT(*) AS count FROM (
            SELECT transaction_id FROM balance_change
            WHERE address_id IN ${ids} AND block_height > 0
            GROUP BY transaction_id
            HAVING ${{raw: havingFilter}}
          ) list
        `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
        totalCount = count
      } else {
        totalCount = await BalanceChange.count({
          where: {addressId: {[$in]: ids}, blockHeight: {[$gt]: 0}},
          distinct: true,
          col: 'transactionId',
          transaction: this.ctx.state.transaction
        })
      }
      if (totalCount === 0) {
        return {totalCount: 0, transactions: []}
      }
      if (havingFilter) {
        transactionIds = (await db.query(sql`
          SELECT MIN(block_height) AS block_height, MIN(index_in_block) AS index_in_block, transaction_id AS transactionId
          FROM balance_change
          WHERE address_id IN ${ids} AND block_height > 0
          GROUP BY transaction_id
          HAVING ${{raw: havingFilter}}
          ORDER BY block_height ${{raw: order}}, index_in_block ${{raw: order}}, transaction_id ${{raw: order}}
          LIMIT ${offset}, ${limit}
        `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})).map(({transactionId}) => transactionId)
      } else {
        transactionIds = (await BalanceChange.findAll({
          where: {addressId: {[$in]: ids}},
          attributes: ['transactionId'],
          order: [['blockHeight', order], ['indexInBlock', order], ['transactionId', order]],
          limit,
          offset,
          transaction: this.ctx.state.transaction
        })).map(({transactionId}) => transactionId)
      }
      list = await db.query(sql`
        SELECT
          transaction.id AS id, transaction.block_height AS blockHeight,
          transaction.index_in_block AS indexInBlock, transaction._id AS transactionId,
          header.hash AS blockHash, header.timestamp AS timestamp,
          list.value AS value
        FROM (
          SELECT MIN(block_height) AS block_height, MIN(index_in_block) AS index_in_block, transaction_id, SUM(value) AS value
          FROM balance_change
          WHERE transaction_id IN ${transactionIds} AND address_id IN ${ids}
          GROUP BY transaction_id
          ORDER BY block_height ${{raw: order}}, index_in_block ${{raw: order}}, transaction_id ${{raw: order}}
        ) list
        INNER JOIN transaction ON transaction._id = list.transaction_id
        LEFT JOIN header ON header.height = transaction.block_height
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    }

    if (reversed) {
      list = list.reverse()
    }
    let initialBalance = 0n
    if (list.length > 0) {
      let {blockHeight, indexInBlock, transactionId} = list[0]
      let [{value}] = await db.query(sql`
        SELECT SUM(value) AS value FROM balance_change
        WHERE address_id IN ${ids}
          AND (block_height, index_in_block, transaction_id) < (${blockHeight}, ${indexInBlock}, ${transactionId})
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      initialBalance = BigInt(value || 0n)
    }
    let transactions = list.map(item => ({
      id: item.id || item.transaction.id,
      ...item.header ? {
        block: {
          hash: item.header.hash,
          height: item.blockHeight,
          timestamp: item.header.timestamp
        }
      } : {},
      ...item.blockHash ? {
        block: {
          hash: item.blockHash,
          height: item.blockHeight,
          timestamp: item.timestamp
        }
      } : {},
      amount: BigInt(item.value),
    }))
    for (let tx of transactions) {
      tx.balance = initialBalance += tx.amount
    }
    if (reversed) {
      transactions = transactions.reverse()
    }
    return {totalCount, transactions}
  }

  async getRichList() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      const {ctx} = this, db = ctx.model
      const {limit, offset} = ctx.state.pagination
      const E = require('../lib/token-evidence')
      const read = async tx => {
        const t = await E.tip(db, tx)
        ctx.assert(t, 503, 'Canonical SQL checkpoint unavailable')
        const source = `FROM transaction_output o JOIN address a ON a._id=o.address_id WHERE a.type BETWEEN 1 AND 4 AND o.block_height BETWEEN 1 AND ? AND (o.input_height IS NULL OR o.input_height>?) AND o.value>0 GROUP BY a._id,a.string`
        const rows = await E.select(db, `WITH balances AS (SELECT a._id id,a.string address,SUM(o.value) balance ${source}) SELECT /*+ MAX_EXECUTION_TIME(2000) */ address,CAST(balance AS CHAR) balance,COUNT(*) OVER() total FROM balances ORDER BY balances.balance DESC,id ASC LIMIT ? OFFSET ?`, [t.height,t.height,limit,offset], tx)
        const total = rows.length ? Number(rows[0].total) : Number((await E.select(db, `SELECT /*+ MAX_EXECUTION_TIME(2000) */ COUNT(*) total FROM (SELECT a._id ${source}) balances`,[t.height,t.height],tx))[0].total)
        ctx.assert(Number.isSafeInteger(total),503,'Ranking unavailable')
        return {totalCount:total,list:rows.map(x=>({address:x.address,balance:BigInt(x.balance)})),height:t.height,blockHash:t.hash,coverage:'INDEXED_NATIVE_ADDRESS_BALANCES'}
      }
      try { return await (ctx.state.transaction ? read(ctx.state.transaction) : db.transaction({isolationLevel:'REPEATABLE READ'},read)) }
      catch (error) { if (error.original?.errno === 3024 || error.parent?.errno === 3024) ctx.throw(503,'Ranking query exceeded safe budget'); throw error }
    }

    const db = this.ctx.model
    const {RichList} = db
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let totalCount = await RichList.count({transaction: this.ctx.state.transaction})
    let list = await db.query(sql`
      SELECT address.string AS address, rich_list.balance AS balance
      FROM (SELECT address_id FROM rich_list ORDER BY balance DESC LIMIT ${offset}, ${limit}) list
      INNER JOIN rich_list USING (address_id)
      INNER JOIN address ON address._id = list.address_id
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return {
      totalCount,
      list: list.map(item => ({
        address: item.address,
        balance: BigInt(item.balance)
      }))
    }
  }

  async updateRichList() {
    const db = this.ctx.model
    const {Address, RichList} = db
    const {sql} = this.ctx.helper
    let transaction = await db.transaction()
    try {
      const blockHeight = this.app.blockchainInfo.tip.height
      let list = await db.query(sql`
        SELECT list.address_id AS addressId, list.balance AS balance
        FROM (
          SELECT address_id, SUM(value) AS balance
          FROM transaction_output
          WHERE
            address_id > 0
            AND (input_height IS NULL OR input_height > ${blockHeight})
            AND (block_height BETWEEN 1 AND ${blockHeight})
            AND value > 0
          GROUP BY address_id
        ) list
        INNER JOIN address ON address._id = list.address_id
        WHERE address.type < ${Address.parseType('contract')}
      `, {type: db.QueryTypes.SELECT, transaction})
      await db.query(sql`DELETE FROM rich_list`, {transaction})
      await RichList.bulkCreate(
        list.map(({addressId, balance}) => ({addressId, balance: BigInt(balance)})),
        {validate: false, transaction, logging: false}
      )
      await transaction.commit()
    } catch (err) {
      await transaction.rollback()
    }
  }

  async getBalanceRanking(addressIds) {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') return null

    if (addressIds.length !== 1) {
      return null
    }
    const {RichList} = this.ctx.model
    const {gt: $gt} = this.app.Sequelize.Op
    let item = await RichList.findOne({
      where: {addressId: addressIds[0]},
      attributes: ['balance'],
      transaction: this.ctx.state.transaction
    })
    if (item == null) {
      return null
    } else {
      return await RichList.count({
        where: {balance: {[$gt]: item.balance.toString()}},
        transaction: this.ctx.state.transaction
      }) + 1
    }
  }
}

module.exports = BalanceService
