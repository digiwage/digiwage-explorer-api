'use strict'
module.exports = () => async function classicTestnetIdentity(ctx, next) {
  const identity = ctx.app.classicTestnetIdentity
  ctx.assert(identity && ctx.app.config.blockchain.chain === 'dwtestnet2026', 503, 'Testnet identity unavailable')
  ctx.set('X-DigiWage-Genesis', identity.genesis)
  ctx.set('Cache-Control', 'no-store')
  // Private admission candidate: no transaction broadcasts or contract writes.
  ctx.assert(ctx.method === 'GET' || ctx.method === 'HEAD', 405, 'Testnet candidate is read-only')
  return next()
}
