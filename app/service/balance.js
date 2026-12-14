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

  // Live native-address history. Every read uses the same canonical SQL snapshot.
  async nativeHistoryState(q, height, selector, value) {
    const {ctx} = this
    const check = (ok, msg) => ctx.assert(ok, 503, msg)
    check(Number.isSafeInteger(height) && height >= 0 && height < 0xffffffff, 'Invalid indexed height')
    check(selector === '_id' || selector === 'string', 'Invalid history selector')
    const rows = await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ a._id aid, a.type, s.address_id summaryId,
      CAST(COALESCE(s.transaction_count,0) AS CHAR) count, CAST(COALESCE(s.total_received,0) AS CHAR) received,
      CAST(COALESCE(s.total_sent,0) AS CHAR) sent FROM address a LEFT JOIN address_summary s ON s.address_id=a._id WHERE a.${selector}=?`, [value])
    if (!rows.length) return null
    check(rows.length === 1, 'Ambiguous address history')
    const a = rows[0]
    if (Number(a.type) < 1 || Number(a.type) > 4) return null
    const [{watermark}] = await q('SELECT /*+ MAX_EXECUTION_TIME(2000) */ MAX(last_height) watermark FROM statistics_daily')
    const s = Number(watermark)
    check(watermark != null && Number.isSafeInteger(s) && s >= 0 && s <= height && height-s <= 10000, 'Address statistics watermark unavailable')
    const sum = async (from,to) => {
      if (from > to) return {count:0, value:0n}
      const [r] = await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ CAST(COUNT(*) AS CHAR) count, CAST(COALESCE(SUM(value),0) AS CHAR) value FROM balance_change WHERE address_id=? AND block_height BETWEEN ? AND ?`, [a.aid,from,to])
      const count = Number(r.count)
      check(Number.isSafeInteger(count) && count >= 0, 'Invalid history count')
      return {count,value:BigInt(r.value)}
    }
    if (a.summaryId == null) check((await sum(0,s)).count === 0, 'Address statistics summary missing')
    const lag = await sum(s+1,height), genesis = await sum(0,0)
    const count = Number(a.count) + lag.count
    check(Number.isSafeInteger(count) && count >= genesis.count, 'Invalid summary count')
    return {aid:a.aid,height,sum,genesis,count,balance:BigInt(a.received)-BigInt(a.sent)+lag.value}
  }

  async nativeHistoryPage(q, state, from, to, count, closing, offset, limit, pending=false) {
    const {ctx} = this
    ctx.assert([count,offset,limit].every(Number.isSafeInteger) && count>=0 && offset>=0 && limit>0 && limit<=1000, 400, 'Invalid history pagination')
    if (offset>=count || from>to) return []
    const n = Math.min(limit,count-offset), aid=state.aid
    const joins = pending
      ? 'FROM balance_change c STRAIGHT_JOIN `transaction` tr ON tr._id=c.transaction_id AND tr.block_height=c.block_height AND tr.index_in_block=c.index_in_block'
      : 'FROM balance_change c STRAIGHT_JOIN `transaction` tr ON tr._id=c.transaction_id AND tr.block_height=c.block_height AND tr.index_in_block=c.index_in_block STRAIGHT_JOIN block b ON b.height=c.block_height STRAIGHT_JOIN header h ON h.height=b.height AND h.hash=b.hash'
    const cols = pending ? 'NULL blockHash,NULL timestamp' : 'LOWER(HEX(b.hash)) blockHash,h.timestamp timestamp'
    const base = `SELECT /*+ MAX_EXECUTION_TIME(2000) */ c.block_height height,c.index_in_block txIndex,c.transaction_id txId,CAST(c.value AS CHAR) amount,LOWER(HEX(tr.id)) transactionId,${cols} ${joins} WHERE c.address_id=? AND c.block_height BETWEEN ? AND ? ORDER BY c.block_height DESC,c.index_in_block DESC,c.transaction_id DESC LIMIT ? OFFSET ?`
    // Recent pages use a bounded prefix; deep pages retain exact semantics and
    // fail explicitly on the SQL budget rather than returning partial balances.
    const prefix = offset+n<=10000
    const rows=await q(base,[aid,from,to,prefix?offset+n:n,prefix?0:offset])
    ctx.assert(rows.length===(prefix?offset+n:n),503,'Canonical history rows incomplete')
    let running=closing
    if (!prefix) {
      const r=rows[0]
      const [x]=await q(`SELECT /*+ MAX_EXECUTION_TIME(2000) */ CAST(COALESCE(SUM(value),0) AS CHAR) value FROM balance_change WHERE address_id=? AND block_height BETWEEN ? AND ? AND (block_height>? OR (block_height=? AND (index_in_block>? OR (index_in_block=? AND transaction_id>?))))`,[aid,from,to,r.height,r.height,r.txIndex,r.txIndex,r.txId])
      running-=BigInt(x.value)
    }
    const result=[]
    for (let i=0;i<rows.length;i++) {
      const r=rows[i]
      ctx.assert(/^[0-9a-f]{64}$/.test(r.transactionId) && (pending || /^[0-9a-f]{64}$/.test(r.blockHash)),503,'Invalid canonical history row')
      if (!prefix || i>=offset) result.push({...r,runningBalance:running.toString()})
      running-=BigInt(r.amount)
    }
    return result
  }

  async liveNativeBalanceHistory(id) {
    const {ctx}=this,db=ctx.model,E=require('../lib/token-evidence')
    const {limit,offset,reversed=true}=ctx.state.pagination
    ctx.assert(Number.isSafeInteger(limit)&&limit>0&&limit<=1000&&Number.isSafeInteger(offset)&&offset>=0,400,'Invalid history pagination')
    try {
      return await db.transaction({isolationLevel:'REPEATABLE READ',readOnly:true},async tx=>{
        const t=await E.mainnetTip(db,tx)
        ctx.assert(t,503,'Canonical indexed checkpoint unavailable')
        const q=(sql,args=[])=>E.select(db,sql,args,tx)
        const st=await this.nativeHistoryState(q,Number(t.height),'_id',id)
        if (!st) return null
        const pending=await st.sum(0xffffffff,0xffffffff), confirmedCount=st.count-st.genesis.count
        const totalCount=confirmedCount+pending.count
        ctx.assert(Number.isSafeInteger(totalCount),503,'Invalid history count')
        if(offset>=totalCount)return {totalCount,transactions:[]}
        const size=Math.min(limit,totalCount-offset), start=reversed?offset:totalCount-offset-size
        const pendingRows=await this.nativeHistoryPage(q,st,0xffffffff,0xffffffff,pending.count,st.balance+pending.value,start,size,true)
        const confirmedRows=pendingRows.length<size ? await this.nativeHistoryPage(q,st,1,st.height,confirmedCount,st.balance,Math.max(0,start-pending.count),size-pendingRows.length) : []
        // A page fully occupied by pending rows must not append a confirmed row.
        const rows=pendingRows.concat(confirmedRows.slice(0,size-pendingRows.length))
        ctx.assert(rows.length===size,503,'Canonical history page incomplete')
        if(!reversed)rows.reverse()
        return {totalCount,transactions:rows.map(r=>({id:Buffer.from(r.transactionId,'hex'),...(r.blockHash?{block:{hash:Buffer.from(r.blockHash,'hex'),height:Number(r.height),timestamp:Number(r.timestamp)}}:{}),amount:BigInt(r.amount),balance:BigInt(r.runningBalance)}))}
      })
    } catch(e) {
      if(e.original?.errno===3024||e.parent?.errno===3024)ctx.throw(503,'Address history query exceeded safe budget')
      throw e
    }
  }

  async liveNativeHistoryWindow(q,height,address,from,to,offset) {
    const st=await this.nativeHistoryState(q,height,'string',address)
    if (!st) return {openingBalance:'0',rows:[],hasMore:false}
    const window=await st.sum(from,to)
    // Choose the nearer end of the chain for the exact opening ledger total.
    const opening=from<=height-from ? (await st.sum(0,from-1)).value : st.balance-(await st.sum(from,height)).value
    const rows=await this.nativeHistoryPage(q,st,from,to,window.count,opening+window.value,offset,26)
    return {openingBalance:opening.toString(),hasMore:rows.length>25,rows:rows.slice(0,25).map(r=>({height:Number(r.height),blockHash:r.blockHash,transactionId:r.transactionId,amount:r.amount,runningBalance:r.runningBalance}))}
  }

  async getBalanceHistory(ids, {nonZero = false} = {}) {
    if (this.app.chain.name === 'digiwage' && process.env.DWE_PRIVATE_DEPLOYMENT !== '1' && !nonZero && ids.length === 1) {
      const live = await this.liveNativeBalanceHistory(ids[0])
      if (live !== null) return live
    }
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
