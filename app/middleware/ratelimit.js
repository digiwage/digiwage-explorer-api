module.exports = () => {
  let active = 0
  return async function concurrencyLimit(ctx, next) {
    ctx.assert(active < 16, 503, 'Explorer API busy')
    ++active
    try {
      await next()
    } finally {
      --active
    }
  }
}
