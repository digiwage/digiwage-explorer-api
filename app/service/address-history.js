const {Service} = require('egg')
const {Readable} = require('node:stream')
const {createHash} = require('node:crypto')
const {setTimeout: sleep} = require('node:timers/promises')
const {nativeTip, select} = require('../lib/token-evidence')

// Retry only a proved, one-block forward projection lag, with a fresh read-only
// transaction each time. Never retry unknown tips, invalid state or query errors.
const HISTORY_LAG = Symbol('history projection catching up')
const HISTORY_RETRY_MS = [250,500,1000,1500]
const PENDING = 0xffffffff
const DAY = 86400000
const RANGE_DAYS = { '7D': 7, '30D': 30, '90D': 90, '1Y': 365 }
const TRANSFER = Buffer.from('ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', 'hex')
const ISO = number => new Date(number).toISOString().slice(0, 10)

class AddressHistory extends Service {
  enabled() {
    return require('../lib/ordinary-network').native(this.app.chain.name) &&
      process.env.DWE_ADDRESS_HISTORY === '1' && this.ctx.state.address.rawAddresses.length === 1
  }

  account() {
    const [address] = this.ctx.state.address.rawAddresses
    const type = this.ctx.model.Address.parseType(address.type)
    return {type, data: address.data, key: Buffer.concat([Buffer.from([type]), address.data])}
  }

  async snapshot(work, anchored = false, exportUpperBound = null) {
    const {ctx} = this
    const db = ctx.model
    ctx.assert(this.enabled(), 503, 'Historical address index unavailable')
    try {
      for (let attempt = 0; ; attempt++) {
        const result = await db.transaction({isolationLevel:'REPEATABLE READ',readOnly:true}, async tx => {
          const tip = anchored ? null : await nativeTip(db,tx,this.app.chain)
          const q = (sql,args=[]) => select(db,sql,args,tx)
          const [state] = await q(`
            SELECT g.generation,g.height,LOWER(HEX(g.hash)) hash,CAST(g.revision AS CHAR) revision
            FROM dwe_history_active a JOIN dwe_history_generation g ON g.generation=a.generation AND g.network=a.network
            JOIN block b ON b.height=0 AND b.hash=g.genesis
            JOIN block b2 ON b2.height=g.height AND b2.hash=g.hash
            JOIN header h ON h.height=b2.height AND h.hash=b2.hash
            WHERE a.network=? AND g.genesis=UNHEX(?) AND g.schema_version=1 AND g.reconciliation IS NOT NULL
          `,[this.app.chain.name,require('../lib/ordinary-network').genesis(this.app.chain)])
          if (!anchored && state && tip && Number.isSafeInteger(state.height) && state.height>=0 &&
              Number.isSafeInteger(tip.height) && tip.height-state.height===1) {
            // Only an explicit, completely projected historical export may use
            // this exception. Confirm the newer indexed block is the canonical
            // child of the active projection in the same read-only transaction.
            if (Number.isSafeInteger(exportUpperBound) && exportUpperBound>=0 && exportUpperBound<=state.height) {
              const [child] = await q(`SELECT 1 AS valid FROM header h JOIN block b
                ON b.height=h.height AND b.hash=h.hash
                WHERE h.height=? AND h.hash=UNHEX(?) AND h.prev_hash=UNHEX(?)`,[tip.height,tip.hash,state.hash])
              ctx.assert(child,503,'Historical address index is catching up')
              return work(q,state,tip)
            }
            return HISTORY_LAG
          }
          ctx.assert(state && (anchored || (tip && state.height===tip.height && state.hash===tip.hash)),503,'Historical address index is catching up')
          return work(q,state)
        })
        if (result !== HISTORY_LAG) return result
        ctx.assert(attempt < HISTORY_RETRY_MS.length,503,'Historical address index is catching up')
        // The previous transaction has finished; never hold a snapshot while waiting.
        await sleep(HISTORY_RETRY_MS[attempt])
      }
    } catch (error) {
      if (error.original?.errno === 3024 || error.parent?.errno === 3024) ctx.throw(503,'Historical query exceeded safe budget')
      throw error
    }
  }

  async pending(q, native, include) {
    if (!include) return []
    const {ctx} = this
    const {type,data} = this.account()
    const ids = ctx.state.address.addressIds
    const id = ids.length ? ids[0] : '0'
    const args = [id,PENDING]
    let streams = 'SELECT transaction_id,index_in_block,value amount FROM balance_change WHERE address_id=? AND block_height=?'
    if (!native) {
      streams += ` UNION ALL SELECT transaction_id,index_in_block,NULL FROM evm_receipt
        WHERE sender_type=? AND sender_data=? AND block_height=?`
      args.push(type,data,PENDING)
      if (type === 1) {
        const topic = Buffer.concat([Buffer.alloc(12),data])
        streams += ` UNION ALL SELECT r.transaction_id,r.index_in_block,NULL
          FROM evm_receipt r JOIN evm_receipt_log l ON l.receipt_id=r._id JOIN contract c ON c.address=l.address
          WHERE r.block_height=? AND l.topic1=? AND (l.topic2=? OR l.topic3=?)
          AND ((c.type='wrc20' AND l.topic3 IS NOT NULL AND l.topic4 IS NULL) OR (c.type='wrc721' AND l.topic4 IS NOT NULL))`
        args.push(PENDING,TRANSFER,topic,topic)
      }
    }
    const rows = await q(`
      SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(t.id)) id, CAST(MAX(p.amount) AS CHAR) amount
      FROM (${streams}) p JOIN \`transaction\` t ON t._id=p.transaction_id AND t.block_height=${PENDING}
      GROUP BY t.id,p.index_in_block,p.transaction_id ORDER BY p.index_in_block,p.transaction_id LIMIT 4097
    `,args)
    ctx.assert(rows.length <= 4096,503,'Pending address history exceeds safe budget')
    return rows
  }

  async rankAt(q,state,height) {
    const [row] = await q(`
      SELECT /*+ MAX_EXECUTION_TIME(2000) */ tx_rank,native_count,CAST(closing AS CHAR) closing
      FROM dwe_history_entry FORCE INDEX (canonical_order)
      WHERE generation=? AND account=? AND block_height<=?
      ORDER BY block_height DESC,index_in_block DESC,transaction_id DESC LIMIT 1
    `,[state.generation,this.account().key,height])
    return row || {tx_rank:0,native_count:0,closing:'0'}
  }

  async page(native, descriptor = {}) {
    const requestedAnchor = descriptor.anchor ?? this.ctx.query.anchor
    return this.snapshot(async (q,state) => {
      const {ctx} = this
      const {limit,offset,reversed=true} = descriptor.pagination || ctx.state.pagination
      const from = descriptor.from ?? (native ? 1 : ctx.state.fromBlock ?? 1)
      const to = descriptor.to ?? (native ? null : ctx.state.toBlock)
      const pending = await this.pending(q,native,from<=PENDING && (to==null || to===PENDING))
      const digest = createHash('sha256').update(JSON.stringify(pending)).digest('hex')
      let height = state.height
      let hash = state.hash
      if (requestedAnchor !== undefined) {
        ctx.assert(typeof requestedAnchor === 'string',400,'Invalid history anchor')
        const parts = /^(\d{1,10})\.(\d{1,20})\.(\d{1,10})\.([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(requestedAnchor)
        ctx.assert(parts,400,'Invalid history anchor')
        height = Number(parts[3])
        hash = parts[4]
        const [canonical] = await q('SELECT 1 FROM block WHERE height=? AND hash=UNHEX(?)',[height,hash])
        ctx.assert(Number(parts[1])===state.generation && parts[2]===state.revision && height<=state.height &&
          canonical && parts[5]===digest,409,'History changed. Refresh from the first page.')
      }
      const anchor = [state.generation,state.revision,height,hash,digest].join('.')
      const lo = await this.rankAt(q,state,Math.min(from-1,height))
      const hi = await this.rankAt(q,state,Math.min(to ?? height,height))
      const column = native ? 'native_rank' : 'tx_rank'
      const countField = native ? 'native_count' : 'tx_rank'
      const first = Number(lo[countField])
      const last = Math.max(first,Number(hi[countField]))
      const confirmed = last-first
      const totalCount = confirmed+pending.length
      ctx.assert(Number.isSafeInteger(totalCount),503,'Invalid history count')
      let openingBalance = lo.closing
      const size = Math.min(limit,Math.max(totalCount-offset,0))
      if (!size) return {totalCount,transactions:[],anchor,openingBalance,closingBalance:openingBalance}
      const start = reversed ? totalCount-offset-size : offset
      const end = start+size
      const n = Math.max(0,Math.min(confirmed,end)-start)
      const rows = n ? await q(`
        SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(t.id)) id,e.block_height blockHeight,
          LOWER(HEX(h.hash)) blockHash,h.timestamp,CAST(e.amount AS CHAR) amount,CAST(e.closing AS CHAR) balance
        FROM dwe_history_entry e FORCE INDEX (${native ? 'native_rank' : 'PRIMARY'})
        JOIN \`transaction\` t ON t._id=e.transaction_id
        JOIN header h ON h.height=e.block_height
        WHERE e.generation=? AND e.account=? AND e.${column} BETWEEN ? AND ?
        ORDER BY e.${column}
      `,[state.generation,this.account().key,first+start+1,first+start+n]) : []
      ctx.assert(rows.length===n,503,'Historical page incomplete')
      if (native && rows.length) openingBalance = (BigInt(rows[0].balance)-BigInt(rows[0].amount)).toString()
      let balance = BigInt(hi.closing)
      for (let i = 0; i < Math.max(0,end-confirmed); i++) {
        const row = pending[i]
        const before = balance
        balance += BigInt(row.amount ?? 0)
        if (i+confirmed >= start) {
          if (native && rows.length===0) openingBalance = before.toString()
          rows.push({...row,balance:balance.toString()})
        }
      }
      const closingBalance = rows.at(-1).balance
      if (reversed) rows.reverse()
      return {totalCount,transactions:native || descriptor.details ? rows : rows.map(r=>r.id),anchor,openingBalance,closingBalance}
    }, requestedAnchor !== undefined)
  }

  async exportRange() {
    const {ctx} = this
    const {query} = ctx
    const parse = (value, fallback) => {
      if (value === undefined) return fallback
      ctx.assert(typeof value === 'string' && /^\d{1,10}$/.test(value) && Number(value)<PENDING,400,'Invalid export height')
      return Number(value)
    }
    const date = value => {
      ctx.assert(typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        Number.isFinite(Date.parse(value)) && ISO(Date.parse(value))===value,400,'Invalid export UTC date')
      return value
    }
    const fromDay = query.fromDay === undefined ? null : date(query.fromDay)
    const toDay = query.toDay === undefined ? null : date(query.toDay)
    ctx.assert(!fromDay || !toDay || fromDay<=toDay,400,'Invalid export date range')
    const fromBlock = parse(query.fromBlock,1)
    const toBlock = parse(query.toBlock,PENDING-1)
    ctx.assert(toBlock>=fromBlock,400,'Invalid export height range')
    return this.snapshot(async (q,state,forwardTip) => {
      if (forwardTip && (fromDay || toDay)) {
        const [coverage] = await q('SELECT MAX(last_height) height FROM statistics_daily')
        ctx.assert(coverage && Number.isSafeInteger(coverage.height) &&
          coverage.height>=state.height && coverage.height<=forwardTip.height,503,'Historical date index is catching up')
      }
      const [lower] = fromDay ? await q('SELECT first_height FROM statistics_daily WHERE date>=? ORDER BY date LIMIT 1',[fromDay]) : []
      const [upper] = toDay ? await q('SELECT last_height FROM statistics_daily WHERE date<=? ORDER BY date DESC LIMIT 1',[toDay]) : []
      return {
        from: Math.max(fromBlock,fromDay ? (lower?.first_height ?? state.height+1) : 0),
        to: Math.min(toBlock,state.height,toDay ? (upper?.last_height ?? -1) : state.height),
        state
      }
    },false,query.toBlock === undefined ? null : toBlock)
  }

  streamCSV(kind, header, anchor, rows, total) {
    const {ctx} = this
    let cancelled = false
    const stream = Readable.from((async function* () {
      yield header.join(',')+'\r\n'
      try {
        for await (const values of rows(()=>cancelled)) {
          if (cancelled) return
          // The export only emits typed identifiers, integer amounts and direction
          // constants. Reject unexpected fields before writing a spreadsheet cell.
          if (!values.every(value=>value==null || /^(?:-?\d+|[0-9a-f]{40}|[0-9a-f]{64}|IN|OUT|SELF)$/.test(String(value)))) {
            throw new Error('Invalid CSV row')
          }
          yield values.join(',')+'\r\n'
        }
      } catch (error) {
        ctx.logger.error('Address history export interrupted: %s',error.message)
        if (!cancelled) yield '# EXPORT INCOMPLETE'+','.repeat(header.length-1)+'\r\n'
      }
    })(),{objectMode:false})
    stream.once('close',()=>{cancelled=true})
    ctx.set('Cache-Control','no-store')
    ctx.set('X-History-Anchor',anchor)
    if (total !== undefined) ctx.set('X-Expected-CSV-Rows',String(total))
    ctx.attachment(`${ctx.params.address}-${kind}-history.csv`)
    ctx.type = 'text/csv'
    ctx.body = stream
  }

  async exportCSV(kind) {
    const {ctx} = this
    const {from,to,state} = await this.exportRange()
    const reversed = ctx.query.reversed !== 'false'
    if (['wrc20','wrc721'].includes(kind)) {
      await this.exportTokenCSV(kind,from,to,state,reversed)
      return
    }
    const native = kind === 'balance'
    const pagination = {limit:250,offset:0,reversed}
    const pendingHash = createHash('sha256').update('[]').digest('hex')
    const anchor = [state.generation,state.revision,state.height,state.hash,pendingHash].join('.')
    const params = {from,to,pagination,details:true,anchor}
    const first = await this.page(native,params)
    const history = this
    this.streamCSV(kind,['TxHash','BlockHeight','UnixTimestamp','ChangeAtomic','ClosingAtomic'],anchor,
      async function* (cancelled) {
        let page = first
        let offset = 0
        for (;;) {
          for (const row of page.transactions) {
            yield [row.id,row.blockHeight,row.timestamp,row.amount,row.balance]
          }
          offset += page.transactions.length
          if (offset===first.totalCount || cancelled()) return
          if (!page.transactions.length) throw new Error('Historical export page incomplete')
          page = await history.page(native,{...params,pagination:{...pagination,offset}})
        }
      },first.totalCount)
  }

  async exportTokenCSV(kind,from,to,anchor,reversed) {
    const {ctx} = this
    const {type,data} = this.account()
    ctx.assert(type===1,400,'Transfer exports require a public key hash address')
    let token = null
    let tokenId = null
    if (ctx.query.token !== undefined) {
      ctx.assert(typeof ctx.query.token==='string' && /^(?:0x)?[a-fA-F0-9]{40}$/.test(ctx.query.token),400,'Invalid token address')
      token = Buffer.from(ctx.query.token.replace(/^0x/,''),'hex')
    }
    if (ctx.query.tokenId !== undefined) {
      ctx.assert(kind==='wrc721' && typeof ctx.query.tokenId==='string' && /^\d{1,78}$/.test(ctx.query.tokenId),400,'Invalid token ID')
      const value = BigInt(ctx.query.tokenId)
      ctx.assert(value < 2n**256n,400,'Invalid token ID')
      tokenId = Buffer.from(value.toString(16).padStart(64,'0'),'hex')
    }
    const order = reversed ? 'DESC' : 'ASC'
    const compare = reversed ? '<' : '>'
    const batch = 250
    const queryPage = async cursor => this.snapshot(async (q,state) => {
      const [block] = await q('SELECT 1 FROM block b JOIN header h ON h.height=b.height AND h.hash=b.hash WHERE b.height=? AND b.hash=UNHEX(?)',
        [anchor.height,anchor.hash])
      ctx.assert(state.generation===anchor.generation && state.revision===anchor.revision &&
        state.height>=anchor.height && block,409,'Transfer export checkpoint changed')
      const stream = async incoming => {
        const column = incoming ? 'to' : 'from'
        const args = incoming ? [data,data,kind,from,to] : [data,kind,from,to]
        if (token) args.push(token)
        if (tokenId) args.push(tokenId)
        if (cursor) args.push(cursor.blockHeight,cursor.blockHeight,cursor.position,cursor.position,cursor.rowId)
        return q(`
          SELECT /*+ MAX_EXECUTION_TIME(2000) */ LOWER(HEX(t.id)) id,x.block_height blockHeight,
            x.index_in_block position,x._id rowId,h.timestamp,LOWER(HEX(x.contract_address)) contract,
            LOWER(HEX(x.from_address)) sender,LOWER(HEX(x.to_address)) recipient,x.log_index logPosition,
            x.token_id tokenId,x.value amount
          FROM (
            SELECT _id,transaction_id,block_height,index_in_block,contract_address,from_address,to_address,log_index,token_id,value
            FROM token_transfer FORCE INDEX (\`${column}\`)
            WHERE ${column}_address=? ${incoming ? 'AND from_address<> ?' : ''}
            AND standard=? AND block_height BETWEEN ? AND ?
            ${token ? 'AND contract_address=?' : ''} ${tokenId ? 'AND token_id=?' : ''}
            ${cursor ? `AND (block_height ${compare} ? OR (block_height=? AND
              (index_in_block ${compare} ? OR (index_in_block=? AND _id ${compare} ?))))` : ''}
            ORDER BY block_height ${order},index_in_block ${order},_id ${order} LIMIT ${batch}
          ) x JOIN \`transaction\` t ON t._id=x.transaction_id
          JOIN header h ON h.height=x.block_height
        `,args)
      }
      const rows = [...await stream(false),...await stream(true)]
      const direction = reversed ? -1 : 1
      return rows.sort((a,b)=>direction*(a.blockHeight-b.blockHeight || a.position-b.position ||
        (BigInt(a.rowId)>BigInt(b.rowId) ? 1 : -1))).slice(0,batch)
    },true)
    const first = await queryPage(null)
    const address = data.toString('hex')
    this.streamCSV(kind,['TxHash','BlockHeight','UnixTimestamp','ContractHex','FromHex','ToHex','Direction',
      'LogIndex','TokenId','ValueAtomic'],[anchor.generation,anchor.revision,anchor.height,anchor.hash].join('.'),
      async function* (cancelled) {
        let page = first
        for (;;) {
          for (const row of page) {
            const direction = row.sender===address ? (row.recipient===address ? 'SELF' : 'OUT') : 'IN'
            const integer = value=>value==null ? null : BigInt('0x'+value.toString('hex')).toString()
            yield [row.id,row.blockHeight,row.timestamp,row.contract,row.sender,row.recipient,direction,
              row.logPosition,integer(row.tokenId),integer(row.amount)]
          }
          if (page.length<batch || cancelled()) return
          page = await queryPage(page.at(-1))
        }
      })
  }

  async chart(range) {
    const {ctx} = this
    ctx.assert(range === 'All' || Object.hasOwn(RANGE_DAYS,range),400,'Invalid chart range')
    return this.snapshot(async (q,state) => {
      const [coverage] = await q(`
        SELECT (SELECT CAST(date AS CHAR) FROM statistics_daily ORDER BY first_height LIMIT 1) firstDay,
          CAST(date AS CHAR) lastDay,first_height lastDayFirstHeight
        FROM statistics_daily WHERE last_height=?
      `,[state.height])
      const account = this.account().key
      const [first] = await q('SELECT CAST(utc_day AS CHAR) day FROM dwe_history_daily WHERE generation=? AND account=? ORDER BY utc_day LIMIT 1',
        [state.generation,account])
      const today = ISO(Date.now())
      const end = today > coverage.lastDay ? today : coverage.lastDay
      const candidateStart = range === 'All' ? (first?.day ?? coverage.firstDay) : ISO(Date.parse(end)-(RANGE_DAYS[range]-1)*DAY)
      const start = candidateStart > coverage.firstDay ? candidateStart : coverage.firstDay
      const [before] = await q(`
        SELECT CAST(e.closing AS CHAR) closing FROM dwe_history_daily d
        JOIN dwe_history_entry e ON e.generation=d.generation AND e.account=d.account AND e.native_rank=d.last_native_rank
        WHERE d.generation=? AND d.account=? AND d.utc_day< ? ORDER BY d.utc_day DESC LIMIT 1
      `,[state.generation,account,start])
      const sparse = await q(`
        SELECT /*+ MAX_EXECUTION_TIME(2000) */ CAST(utc_day AS CHAR) day,
          last_native_rank-first_native_rank+1 count,CAST(received AS CHAR) received,
          CAST(sent AS CHAR) sent
        FROM dwe_history_daily FORCE INDEX (PRIMARY)
        WHERE generation=? AND account=? AND utc_day BETWEEN ? AND ? ORDER BY utc_day
      `,[state.generation,account,start,end])
      const points = []
      const openingBalance = before?.closing ?? '0'
      let closing = BigInt(openingBalance)
      let i = 0
      for (let date = Date.parse(start); date <= Date.parse(end); date += DAY) {
        const day = ISO(date)
        const row = sparse[i]?.day === day ? sparse[i++] : null
        if (row) closing += BigInt(row.received) - BigInt(row.sent)
        points.push({day,count:row ? Number(row.count) : 0,received:row?.received ?? '0',sent:row?.sent ?? '0',closing:closing.toString()})
      }
      const last = await this.rankAt(q,state,state.height)
      const closingBalance = closing.toString()
      ctx.assert(closingBalance === last.closing,503,'Historical closing balance failed reconciliation')
      const pending = await this.pending(q,true,true)
      return {range,openingBalance,closingBalance,confirmedCount:Number(last.native_count),points,
        pending:{count:pending.length,net:pending.reduce((sum,row)=>sum+BigInt(row.amount),0n).toString()},
        coverage:{fromHeight:0,toHeight:state.height,hash:state.hash,firstDay:coverage.firstDay,
          lastIndexedDay:coverage.lastDay,partialDay:today,lastDayFirstHeight:coverage.lastDayFirstHeight}}
    })
  }
}

module.exports = AddressHistory
