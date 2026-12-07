'use strict'
const {Service}=require('egg')
const {tip,evidence,materialized}=require('../lib/token-evidence')
class TokenCheckpointService extends Service {
 async read(){
  const {ctx}=this,db=ctx.model
  if(ctx.state.transaction)return this.readSnapshot(ctx.state.transaction)
  return db.transaction({isolationLevel:'REPEATABLE READ'},tx=>this.readSnapshot(tx))
 }
 async readSnapshot(tx){
  const db=this.ctx.model,t=await tip(db,tx);if(!t)return null
  try{const e=await evidence(db,t,tx);return e?await materialized(db,e,tx):null}
  catch(err){if(err.code==='ERR_ASSERTION'||err instanceof SyntaxError)return null;throw err}
 }
 async forContract(address){const rows=await this.read();return rows===null?undefined:(rows.find(r=>r.address===address)||null)}
}
module.exports=TokenCheckpointService
