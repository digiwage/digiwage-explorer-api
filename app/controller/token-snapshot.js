'use strict'
const {Controller}=require('egg')
class TokenSnapshotController extends Controller {
  async index(){
    const {ctx}=this
    ctx.assert(process.env.DWE_PRIVATE_DEPLOYMENT==='1',404)
    const address=ctx.query.address
    ctx.assert(address===undefined||(typeof address==='string'&&/^[0-9a-f]{40}$/.test(address)),400,'Invalid contract address')
    const result=await ctx.service.tokenSnapshot.read(address)
    if(!result){ctx.status=503;ctx.body={error:'HISTORICAL_TOKEN_EVIDENCE_UNAVAILABLE'};return}
    ctx.set('Cache-Control','no-store')
    ctx.body=result
  }
}
module.exports=TokenSnapshotController
