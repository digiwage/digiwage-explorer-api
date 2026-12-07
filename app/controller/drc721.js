const {Controller} = require('egg')
function unavailable(ctx, error) {
  ctx.status = 503
  ctx.body = {error, coverage: 'UNVERIFIED_INCOMPLETE'}
}

class DRC721Controller extends Controller {
  async list() {
    return this.events(null)
  }

  async transactions() {
    return this.events(this.ctx.state.token.contractAddress)
  }

  async owner() {
    const {ctx}=this
    const id=ctx.params.tokenId
    ctx.assert(/^(0|[1-9][0-9]{0,77})$/.test(id)&&BigInt(id)<(1n<<256n),400)
    const result=await ctx.service.tokenEventLedger.owner(ctx.state.token.contractAddress,id)
    if (!result) return unavailable(ctx,'QRC721_OWNER_UNAVAILABLE')
    ctx.body=result
  }

  async events(contract) {
    const result = await this.ctx.service.tokenEventLedger.read(contract)
    if (!result) return unavailable(this.ctx, 'QRC721_PROJECTION_UNAVAILABLE')
    this.ctx.body = result
  }
}

module.exports = DRC721Controller
