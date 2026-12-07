const {Controller} = require('egg')
const abiLib = require('../lib/abi')

class MiscController extends Controller {
  // ?query= : legacy single classification ({type}) used by redirects
  // ?q=     : typed result list for search suggestions
  async classify() {
    let {ctx} = this
    if (ctx.query.q != null && ctx.query.query == null) {
      let query = String(ctx.query.q).trim()
      ctx.assert(query.length > 0 && query.length <= 128, 400)
      let limit = Number.parseInt(ctx.query.limit || 10)
      ctx.assert(limit > 0 && limit <= 25, 400)
      ctx.body = {query, results: await ctx.service.search.search(query, limit)}
      return
    }
    ctx.body = await ctx.service.misc.classify(String(ctx.query.query || ''))
  }

  async method() {
    let {ctx} = this
    ctx.assert(/^(0x)?[0-9a-f]{8}$/i.test(ctx.params.selector), 400)
    let method = abiLib.lookupMethod(ctx.params.selector)
    ctx.assert(method, 404)
    ctx.body = method
  }

  async event() {
    let {ctx} = this
    ctx.assert(/^(0x)?[0-9a-f]{64}$/i.test(ctx.params.topic), 400)
    let events = abiLib.lookupEvents(ctx.params.topic)
    ctx.assert(events.length, 404)
    ctx.body = events
  }

  async richList() {
    let {ctx} = this
    let {totalCount, list} = await ctx.service.balance.getRichList()
    ctx.body = {
      totalCount,
      list: list.map(item => ({
        address: item.addressHex ? item.addressHex.toString('hex') : item.address,
        addressHex: item.addressHex && item.addressHex.toString('hex'),
        balance: item.balance.toString()
      }))
    }
  }

  async biggestMiners() {
    let {ctx} = this
    let lastNBlocks = null
    if (ctx.query.blocks && /^[1-9]\d*$/.test(ctx.query.blocks)) {
      lastNBlocks = Number.parseInt(ctx.query.blocks)
    }
    let {totalCount, list} = await ctx.service.block.getBiggestMiners(lastNBlocks)
    ctx.body = {
      totalCount,
      list: list.map(item => ({
        address: item.address,
        blocks: item.blocks,
        balance: item.balance.toString()
      }))
    }
  }

  async prices() {
    this.ctx.body = JSON.parse(await this.app.redis.hget(this.app.name, 'qtum-price'))
  }
}

module.exports = MiscController
