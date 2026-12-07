const {Service} = require('egg')

class InfoService extends Service {
  async getInfo() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      const {tip, mainnetTip} = require('../lib/token-evidence')
      const legacy = this.app.chain.name === 'digiwage'
      const genesis = this.app.config.requestPolicy.genesis
      const read = async tx => {
        const t = await (legacy ? mainnetTip : tip)(this.ctx.model, tx)
        this.ctx.assert(t, 503, 'Canonical SQL checkpoint unavailable')
        // R4: publish bounded, chain-checked primary Core statistics without exposing RPC credentials.
        const out = {height: t.height, blockHash: t.hash, coverage: 'INDEXED_CHECKPOINT_ONLY',
          supply: null, netStakeWeight: null, feeRate: null, feeStatus: "SNAPSHOT_UNAVAILABLE", tokenLedgerStatus: legacy ? "NOT_ACTIVE_AT_INDEXED_CHECKPOINT" : "UNAVAILABLE", dgpInfo: {}}
        try {
          const {readFile} = require('node:fs/promises')
          const m = JSON.parse(await readFile(process.env.DWE_METRICS_FILE || (legacy
            ? '/run/dwe-mainnet-metrics/metrics.json'
            : '/run/dwe3n-000009c2139d-metrics/metrics.json'), 'utf8'))
          const age = Date.now() - m.sampledAt
          const uint = x => Number.isSafeInteger(x) && x >= 0
          const hash = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
          if (m.genesis === genesis &&
              uint(m.sampledAt) && age >= -2000 && age <= 90000 &&
              uint(m.anchorHeight) && uint(m.coreHeight) && hash(m.anchorHash) && hash(m.coreHash) &&
              (legacy
                ? m.anchorHeight === t.height && m.coreHeight === t.height && m.anchorHash === t.hash && m.coreHash === t.hash
                : m.anchorHeight <= t.height && m.anchorHeight <= m.coreHeight &&
                  t.height - m.anchorHeight <= 100 && m.coreHeight - m.anchorHeight <= 100)) {
            const {select} = require('../lib/token-evidence')
            const rows = await select(this.ctx.model, 'SELECT LOWER(HEX(hash)) hash FROM block WHERE height=?', [m.anchorHeight], tx)
            const source = m.coreHeight <= t.height ? await select(this.ctx.model, 'SELECT LOWER(HEX(hash)) hash FROM block WHERE height=?', [m.coreHeight], tx) : null
            if (rows.length === 1 && rows[0].hash === m.anchorHash && (!source || (source.length === 1 && source[0].hash === m.coreHash))) {
              if (typeof m.supply === 'number' && Number.isFinite(m.supply) && m.supply >= 0) out.supply = m.supply
              if (!legacy && uint(m.minGasPrice) && uint(m.blockGasLimit) && uint(m.maxBlockSize) && m.blockGasLimit > 0 && m.maxBlockSize > 0) {
                out.dgpInfo = {minGasPrice: m.minGasPrice, blockGasLimit: m.blockGasLimit, maxBlockSize: m.maxBlockSize}
              }
              if (typeof m.feeRate === 'number' && Number.isFinite(m.feeRate) && m.feeRate > 0) out.feeRate = m.feeRate
              if (out.feeRate !== null) out.feeStatus = 'AVAILABLE'
              else if (['INSUFFICIENT_HISTORY', 'CORE_NO_ESTIMATE', 'RPC_FAILED', 'INVALID_RESPONSE'].includes(m.feeStatus)) out.feeStatus = m.feeStatus
              if (uint(m.netStakeWeight) && m.netStakeWeight > 0) out.netStakeWeight = m.netStakeWeight
              out.metricSource = {core: legacy ? 'PRIMARY_V2_CORE' : 'PRIMARY_V3_CORE', coreHeight: m.coreHeight, coreBlockHash: m.coreHash,
                sampledAt: m.sampledAt, indexedAnchorHeight: m.anchorHeight, indexedAnchorHash: m.anchorHash,
                stakeWeight: out.netStakeWeight === null ? null : 'PRIMARY_CORE_RPC'}
            }
          }
        } catch (_) { /* Missing, stale or invalid evidence: keep unavailable. */ }
        if (out.netStakeWeight === null) {
          try {
            // Use the existing DigiWage header estimator, bounded to this canonical SQL checkpoint.
            const cached = this.app._dweR4StakeEstimate
            const n = cached && cached.hash === t.hash ? cached.value : await this.getStakeWeight(t.height, tx)
            if (Number.isFinite(n) && n > 0 && n < 1e21) this.app._dweR4StakeEstimate = {hash: t.hash, value: n}
            if (Number.isFinite(n) && n >= 1 && n < 1e21) {
              out.netStakeWeight = Math.round(n)
              out.metricSource = {...out.metricSource, stakeWeight: 'INDEXED_HEADER_ESTIMATE', stakeWeightHeight: t.height}
            }
          } catch (_) { /* Preserve checkpoint response if estimator unavailable. */ }
        }
        if (!legacy) {
          try {
            const {select} = require('../lib/token-evidence')
            const {ready} = require('../lib/token-inventory-reader')
            const q = (sql, args = []) => select(this.ctx.model, sql, args, tx)
            if (await ready(q, t)) out.tokenLedgerStatus = 'EVENT_DERIVED_CHECKPOINT_READY'
          } catch (_) { /* Never claim readiness without canonical cursor agreement. */ }
        }
        return out
      }
      return this.ctx.state.transaction ? read(this.ctx.state.transaction) :
        this.ctx.model.transaction({isolationLevel: 'REPEATABLE READ'}, read)
    }
    this.ctx.assert(this.app.blockchainInfo.tip, 503, 'Indexer tip unavailable')
    let height = this.app.blockchainInfo.tip.height
    let stakeWeight = JSON.parse(await this.app.redis.hget(this.app.name, 'stakeweight')) || 0
    let feeRates = JSON.parse(await this.app.redis.hget(this.app.name, 'feerate')) || []
    let feeRate = feeRates.find(item => item.blocks === 10)?.feeRate || 0.004
    let dgpInfo = JSON.parse(await this.app.redis.hget(this.app.name, 'dgpinfo')) || {}
    return {
      height,
      supply: await this.getTotalSupply(),
      ...this.app.chain.name === 'mainnet' ? {circulatingSupply: await this.getCirculatingSupply()} : {},
      netStakeWeight: Math.round(stakeWeight),
      feeRate,
      dgpInfo
    }
  }

  async getTotalSupply() {
    this.ctx.assert(process.env.DWE_PRIVATE_DEPLOYMENT !== '1', 503, 'Verified supply unavailable')
    // DigiWage chains keep the legacy reward schedule; the node tracks the
    // exact money supply.
    if (this.app.chain.wireFormat === 'digiwage') {
      let client = new this.app.chainlib.rpc(this.app.config.indexer.rpc)
      return (await client.getblockchaininfo()).moneysupply
    }
    let height = this.app.blockchainInfo.tip.height
    if (height <= this.app.chain.lastPoWBlockHeight) {
      return height * 20000
    } else {
      let supply = 1e8
      let reward = 4
      let interval = 985500
      let stakeHeight = height - this.app.chain.lastPoWBlockHeight
      let halvings = 0
      while (halvings < 7 && stakeHeight > interval) {
        supply += interval * reward / (1 << halvings++)
        stakeHeight -= interval
      }
      supply += stakeHeight * reward / (1 << halvings)
      return supply
    }
  }

  getTotalMaxSupply() {
    // Legacy nMaxMoneyOut (MAX_MONEY in the DigiWage core).
    if (this.app.chain.wireFormat === 'digiwage') return 120000000
    return 1e8 + 985500 * 4 * (1 - 1 / 2 ** 7) / (1 - 1 / 2)
  }

  async getCirculatingSupply() {
    let totalSupply = await this.getTotalSupply()
    if (this.app.chain.name === 'mainnet') {
      return totalSupply - 575e4
    } else {
      return totalSupply
    }
  }

  async getStakeWeight(checkpointHeight, checkpointTx) {
    const {Header} = this.ctx.model
    const {gte: $gte, lte: $lte} = this.app.Sequelize.Op
    const bounded = checkpointHeight !== undefined
    const tx = bounded ? checkpointTx : this.ctx.state.transaction
    let height = bounded ? checkpointHeight : await Header.aggregate('height', 'max', {transaction: tx})
    if (bounded && (!Number.isSafeInteger(height) || height < 500 ||
        this.app.chain.wireFormat !== 'digiwage' ||
        !Number.isSafeInteger(this.app.chain.lastPoWBlockHeight) ||
        height - 500 <= this.app.chain.lastPoWBlockHeight)) return 0
    let list = await Header.findAll({
      where: {height: bounded ? {[$gte]: height - 500, [$lte]: height} : {[$gte]: height - 500}},
      attributes: bounded ? ['height', 'timestamp', 'bits'] : ['timestamp', 'bits'],
      order: [['height', 'ASC']],
      transaction: tx
    })
    if (bounded && (list.length !== 501 || list.some((x, i) => Number(x.height) !== height - 500 + i || !Number.isFinite(Number(x.timestamp)) || !Number.isFinite(x.difficulty) || x.difficulty <= 0))) return 0
    if (list.length < 2) return 0
    let interval = list[list.length - 1].timestamp - list[0].timestamp
    if (interval <= 0) return 0
    let sum = list.slice(1)
      .map(x => x.difficulty)
      .reduce((x, y) => x + y)
    // The DigiWage kernel checks hash < target * (value / 100): the same
    // difficulty means 100x the stake weight of the standard target * value.
    let kernelScale = this.app.chain.wireFormat === 'digiwage' ? 100 : 1
    return sum * 2 ** 32 * this.app.chain.stakeTimeStep * kernelScale / interval
  }

  async getFeeRates() {
    let client = new this.app.chainlib.rpc(this.app.config.indexer.rpc)
    let results = await Promise.all([2, 4, 6, 10, 12, 24].map(blocks => client.estimatesmartfee(blocks)))
    return [
      {blocks: 2, feeRate: results[0].feerate || 0.004},
      {blocks: 4, feeRate: results[1].feerate || 0.004},
      {blocks: 6, feeRate: results[2].feerate || 0.004},
      {blocks: 10, feeRate: results[3].feerate || 0.004},
      {blocks: 12, feeRate: results[4].feerate || 0.004},
      {blocks: 24, feeRate: results[5].feerate || 0.004}
    ]
  }

  async getDGPInfo() {
    let client = new this.app.chainlib.rpc(this.app.config.indexer.rpc)
    let info = await client.getdgpinfo()
    return {
      maxBlockSize: info.maxblocksize,
      minGasPrice: info.mingasprice,
      blockGasLimit: info.blockgaslimit
    }
  }
}

module.exports = InfoService
