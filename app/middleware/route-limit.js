const ratelimit = require('koa-ratelimit')

// Per-route limit on top of the global concurrency limit, counted per client
// address under its own name in the app's redis.
module.exports = ({name, duration, max}, app) => ratelimit({
  driver: 'redis',
  db: app.redis,
  headers: {
    remaining: 'Rate-Limit-Remaining',
    reset: 'Rate-Limit-Reset',
    total: 'Rate-Limit-Total'
  },
  errorMessage: 'Rate Limit Exceeded',
  duration,
  max,
  id: ctx => `${app.name}-${name}-${ctx.get('cf-connecting-ip') || ctx.get('x-forwarded-for') || ctx.ip}`
})
