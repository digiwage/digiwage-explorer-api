const ratelimit = require('koa-ratelimit')

// Tighter per-route limit on top of the global one, counted separately
// per client address under its own name.
module.exports = ({name, duration, max}, app) => ratelimit({
  db: app.config.ratelimit.db,
  headers: app.config.ratelimit.headers,
  errorMessage: app.config.ratelimit.errorMessage,
  duration,
  max,
  id: ctx => `${app.name}-${name}-${ctx.get('cf-connecting-ip') || ctx.get('x-forwarded-for') || ctx.ip}`
})
