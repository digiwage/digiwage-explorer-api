const {Controller} = require('egg')

class MiscController extends Controller {
  async classify() {
    const {ctx} = this
    const raw = ctx.querystring
    const match = typeof raw === 'string' && raw.length <= 2048 && /^([^&=]+)=([^&]*)$/.exec(raw)
    ctx.assert(match, 400, 'Invalid search query')

    let key
    let query
    try {
      key = decodeURIComponent(match[1].replace(/\+/g, ' '))
      query = decodeURIComponent(match[2].replace(/\+/g, ' '))
    } catch (error) {
      if (!(error instanceof URIError)) throw error
      ctx.throw(400, 'Invalid search query')
    }
    ctx.assert(key === 'query' && query.trim() && Buffer.byteLength(query) <= 128 &&
      !Array.prototype.some.call(query, char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127), 400, 'Invalid search query')
    ctx.body = await ctx.service.misc.classify(query)
  }

  async richList() {
    let {ctx} = this
    let {totalCount, list, height, blockHash, coverage} = await ctx.service.balance.getRichList()
    ctx.body = {
      totalCount,
      ...(coverage ? {height,blockHash,coverage} : {}),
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
