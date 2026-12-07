'use strict'

module.exports = ({publicOrigin, genesis} = {}) => async function requestPolicy(ctx, next) {
  ctx.set('X-DigiWage-Genesis',genesis)
  ctx.set('Cache-Control','no-store')
  ctx.set('X-Content-Type-Options', 'nosniff')
  ctx.set('Referrer-Policy', 'no-referrer')
  ctx.set('X-Frame-Options', 'DENY')
  ctx.assert(ctx.url.length <= 4096, 414)
  ctx.assert(ctx.method === 'GET' || ctx.method === 'HEAD', 405)
  const origin = ctx.get('Origin')
  ctx.assert(!origin || origin === publicOrigin, 403)
  const length = ctx.get('Content-Length')
  ctx.assert((!length || length === '0') && !ctx.get('Transfer-Encoding'), 413)
  return next()
}
