'use strict'
module.exports=()=>async function nativeIdentity(ctx,next){
  const identity=ctx.app.nativeIdentity
  ctx.assert(identity && identity.genesis===ctx.app.chain.genesisHash,503,'Native chain identity unavailable')
  ctx.set('X-DigiWage-Genesis',identity.genesis)
  ctx.set('X-Content-Type-Options','nosniff')
  ctx.set('Cache-Control','no-store')
  if(ctx.app.config.nativeReadOnly)ctx.assert(ctx.method==='GET'||ctx.method==='HEAD',405,'Explorer is read-only')
  return next()
}
