'use strict'
const {Service}=require('egg')
const E=require('../lib/token-evidence')
// Immutable, previously authenticated evidence. Never substitutes for current state.
class TokenSnapshotService extends Service {
  async read(address){
    const {ctx}=this, db=ctx.model
    const read=async tx=>{
      const t=await E.tip(db,tx)
      if(!t)return null
      const found=await require('../lib/historical-token-evidence').latest((sql,args)=>E.select(db,sql,args,tx),t,address)
      if(!found)return null
      const d={height:found.height,hash:found.hash}
      const records=found.records.map(x=>({address:x.address,name:x.name,symbol:x.symbol,decimals:x.decimals,totalSupply:x.supply,
        ...(address?{balances:Object.entries(x.balances).map(([account,balance])=>({account,balance}))}:{})}))
      return {height:d.height,blockHash:d.hash,indexedHeight:t.height,indexedBlockHash:t.hash,
        coverage:'HISTORICAL_VERIFIED_SAMPLES_NOT_CURRENT',completeHolderProjection:false,wrc721Complete:false,records}
    }
    return ctx.state.transaction?read(ctx.state.transaction):db.transaction({isolationLevel:'REPEATABLE READ'},read)
  }
}
module.exports=TokenSnapshotService
