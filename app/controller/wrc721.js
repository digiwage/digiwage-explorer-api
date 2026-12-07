const {Controller} = require('egg')

function unavailable(ctx, error) {
  ctx.status = 503
  ctx.body = {error, coverage: 'UNVERIFIED_INCOMPLETE'}
}

class WRC721Controller extends Controller {
  async list() {
    const {ctx} = this
    // Journal deployments serve the canonical token event ledger instead.
    if (process.env.DWE_TOKEN_EVENT_LEDGER === '1') return this.events(null)
    let {totalCount, tokens} = await ctx.service.wrc721.listWRC721Tokens()
    ctx.body = {
      totalCount,
      tokens: tokens.map(item => ({
        address: item.addressHex.toString('hex'),
        addressHex: item.addressHex.toString('hex'),
        name: item.name,
        symbol: item.symbol,
        totalSupply: item.totalSupply.toString(),
        holders: item.holders
      }))
    }
  }

  async summary() {
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc721', 404)
    let summary = await ctx.service.token.getWRC721Summary(ctx.state.token.contractAddress)
    ctx.assert(summary, 404)
    ctx.body = summary
  }

  async holders() {
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc721', 404)
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    ctx.body = await ctx.service.token.getWRC721Holders(ctx.state.token.contractAddress)
  }

  async inventory() {
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc721', 404)
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    ctx.body = await ctx.service.token.getWRC721Inventory(ctx.state.token.contractAddress)
  }

  async transfers() {
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc721', 404)
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    let tokenId = null
    if (ctx.query.tokenId != null) {
      tokenId = ctx.service.token.parseTokenId(ctx.query.tokenId)
      ctx.assert(tokenId, 400)
    }
    ctx.body = await ctx.service.token.getWRC721Transfers(ctx.state.token.contractAddress, {tokenId, blockFilter: true})
  }

  async allTransfers() {
    const {ctx} = this
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    ctx.body = await ctx.service.token.getWRC721Transfers(null)
  }

  async tokenInfo() {
    const {ctx} = this
    ctx.assert(ctx.state.token.type === 'wrc721', 404)
    let tokenId = ctx.service.token.parseTokenId(ctx.params.tokenId)
    ctx.assert(tokenId, 400)
    ctx.body = await ctx.service.token.getWRC721Token(ctx.state.token.contractAddress, tokenId)
  }

  async transactions() {
    return this.events(this.ctx.state.token.contractAddress)
  }

  async owner() {
    const {ctx} = this
    const id = ctx.params.tokenId
    ctx.assert(/^(0|[1-9][0-9]{0,77})$/.test(id) && BigInt(id) < (1n << 256n), 400)
    const result = await ctx.service.tokenEventLedger.owner(ctx.state.token.contractAddress, id)
    if (!result) return unavailable(ctx, 'WRC721_OWNER_UNAVAILABLE')
    ctx.body = result
  }

  async events(contract) {
    const result = await this.ctx.service.tokenEventLedger.read(contract)
    if (!result) return unavailable(this.ctx, 'WRC721_PROJECTION_UNAVAILABLE')
    this.ctx.body = result
  }
}

module.exports = WRC721Controller
