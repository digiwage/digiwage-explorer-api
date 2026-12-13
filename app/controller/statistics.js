const {Controller} = require('egg')
const aggregate = require('../lib/canonical-aggregate')

class StatisticsController extends Controller {
  async dailyTransactions() {
    const {app, ctx} = this
    let indexed = await ctx.service.statistics.getIndexedDays()
    if (indexed) {
      ctx.body = indexed.map(day => ({
        time: new Date(day.timestamp * 1000),
        transactionCount: day.transactions,
        contractTransactionCount: day.contractTransactions
      }))
      return
    }
    let dailyTransactions = JSON.parse(await app.redis.hget(app.name, 'daily-transactions') || '[]')
    ctx.body = dailyTransactions.map(({timestamp, transactionsCount, contractTransactionsCount}) => ({
      time: new Date(timestamp * 1000),
      transactionCount: transactionsCount,
      contractTransactionCount: contractTransactionsCount
    }))
  }

  async blockInterval() {
    const {app, ctx} = this
    if (aggregate.enabled(app)) {
      ctx.body = await ctx.service.statistics.getBlockIntervalStatistics()
    } else {
      ctx.body = JSON.parse(await app.redis.hget(app.name, 'block-interval') || '[]')
    }
  }

  // Precomputed chart statistics (see app.js update-chart-statistics)
  async chart() {
    const {app, ctx} = this
    if (ctx.params.name === 'daily-blocks') {
      ctx.body = (await this.getDays()).map(day => ({
        timestamp: day.timestamp,
        blocks: day.blocks,
        averageBlockTime: day.averageBlockTime,
        difficulty: day.difficulty || 0,
        size: day.size
      }))
      return
    }
    if (['daily-supply', 'daily-stakers'].includes(ctx.params.name)) {
      let indexed = await ctx.service.statistics.getIndexedDays()
      if (indexed) {
        ctx.body = ctx.params.name === 'daily-supply'
          ? indexed.map(day => ({timestamp: day.timestamp, minted: day.minted, supply: day.supply}))
          : indexed.filter(day => day.stakedBlocks > 0)
            .map(day => ({timestamp: day.timestamp, stakers: day.stakers, blocks: day.stakedBlocks}))
        return
      }
    }
    ctx.body = JSON.parse(await app.redis.hget(app.name, ctx.params.name) || '[]')
  }

  async summary() {
    this.ctx.body = await this.ctx.service.statistics.getSummary()
  }

  // Incrementally computed daily statistics, optionally the last ?days= days
  async getDays() {
    const {ctx} = this
    let days = await ctx.service.statistics.getDays()
    if (ctx.query.days != null) {
      ctx.assert(/^[1-9]\d{0,4}$/.test(ctx.query.days), 400)
      let since = Math.floor(Date.now() / 1000 / 86400 - Number(ctx.query.days) + 1) * 86400
      days = days.filter(day => day.timestamp >= since)
    }
    return days
  }

  async daily() {
    const {ctx} = this
    let days = await this.getDays()
    const projections = {
      'daily-block-size': day => ({
        blocks: day.blocks, totalSize: day.size, averageSize: day.averageSize
      }),
      'daily-block-time': day => ({
        blocks: day.blocks, averageBlockTime: day.averageBlockTime
      }),
      'daily-fees': day => ({
        transactions: day.transactions, fees: day.fees, gasRefunds: day.gasRefunds == null ? null : day.gasRefunds,
        averageFee: day.feePayingTransactions > 0
          ? (BigInt(day.fees) / BigInt(day.feePayingTransactions)).toString() : '0'
      }),
      'daily-gas-used': day => ({
        contractCalls: day.contractCalls == null ? null : day.contractCalls,
        failedContractCalls: day.failedContractCalls == null ? null : day.failedContractCalls,
        gasUsed: day.gasUsed
      }),
      'daily-new-contracts': day => ({
        contracts: day.newContracts, wrc20: day.newWrc20 == null ? null : day.newWrc20,
        wrc721: day.newWrc721 == null ? null : day.newWrc721
      }),
      'daily-active-addresses': day => ({
        activeAddresses: day.activeAddresses, newAddresses: day.newAddresses
      }),
      'daily-token-transfers': day => ({
        wrc20: day.wrc20Transfers == null ? null : day.wrc20Transfers,
        wrc721: day.wrc721Transfers == null ? null : day.wrc721Transfers,
        total: day.tokenTransfers
      }),
      'daily-new-tokens': day => ({
        wrc20: day.newWrc20 == null ? null : day.newWrc20,
        wrc721: day.newWrc721 == null ? null : day.newWrc721
      }),
      'daily-staking-rewards': day => ({
        blocks: day.blocks, stakedBlocks: day.stakedBlocks, stakers: day.stakers,
        rewards: day.rewards, minted: day.minted, fees: day.fees,
        averageReward: day.blocks ? (BigInt(day.rewards) / BigInt(day.blocks)).toString() : '0'
      })
    }
    let project = projections[ctx.params.name]
    ctx.body = days.map(day => ({timestamp: day.timestamp, ...project(day)}))
  }

  async addressGrowth() {
    const {app, ctx} = this
    let indexed = await ctx.service.statistics.getIndexedDays()
    if (indexed) {
      let count = 0
      ctx.body = indexed.map(day => {
        count += day.newAddresses
        return {time: new Date(day.timestamp * 1000), addresses: count}
      })
      return
    }
    let addressGrowth = JSON.parse(await app.redis.hget(app.name, 'address-growth') || '[]')
    ctx.body = addressGrowth.map(({timestamp, count}) => ({
      time: new Date(timestamp * 1000),
      addresses: count
    }))
  }
}

module.exports = StatisticsController
