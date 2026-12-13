module.exports = (options = {}, app) => {
  const config = app?.config?.apiAdmission || options
  const maxActive = config.maxActive ?? 16
  const maxQueued = config.maxQueued ?? 32
  const waitMs = config.waitMs ?? 2000
  if (!Number.isInteger(maxActive) || maxActive < 1 || maxActive > 32 ||
      !Number.isInteger(maxQueued) || maxQueued < 0 || maxQueued > 64 ||
      !Number.isInteger(waitMs) || waitMs < 1 || waitMs > 5000) throw Error('Invalid API admission configuration')
  let active = 0
  const queue = []
  function acquire() {
    if (active < maxActive && queue.length === 0) { ++active; return Promise.resolve(true) }
    if (queue.length >= maxQueued) return Promise.resolve(false)
    return new Promise(resolve => {
      const entry = {resolve, timer: null}
      entry.timer = setTimeout(() => {
        const index = queue.indexOf(entry)
        if (index !== -1) { queue.splice(index, 1); resolve(false) }
      }, waitMs)
      queue.push(entry)
    })
  }
  function release() {
    if (queue.length) {
      const entry = queue.shift()
      clearTimeout(entry.timer)
      entry.resolve(true) // transfer the active slot, do not increment it
    } else --active
  }
  return async function concurrencyLimit(ctx, next) {
    if (!await acquire()) {
      ctx.app?.logger?.warn('DWE_API_ADMISSION_REJECT')
      ctx.status = 503
      ctx.set('Retry-After', '2')
      ctx.set('Cache-Control', 'no-store')
      ctx.body = {error: 'Explorer API busy'}
      return
    }
    try {
      if (ctx.req?.aborted || ctx.res?.destroyed) return
      await next()
    } finally { release() }
  }
}
