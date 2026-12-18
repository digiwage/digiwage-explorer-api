const MAX_LIMIT = 100
const MAX_OFFSET = 100000

function integer(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : NaN
  }
  return typeof value === 'string' && /^\d{1,16}$/.test(value) ? Number(value) : NaN
}

module.exports = ({defaultPageSize = MAX_LIMIT, recentHistoryWindow = false, rankedHistory = false, unspentPage = false} = {}) => async function pagination(ctx, next) {
  if (!['GET', 'POST'].includes(ctx.method)) return next()

  const input = ctx.method === 'GET' ? ctx.query : ctx.request.body
  const object = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  const has = key => Object.prototype.hasOwnProperty.call(object, key)
  const aliases = [
    ['limit', 'offset'],
    ['pageSize', 'pageIndex'],
    ['pageSize', 'page'],
    ['from', 'to']
  ]
  const groups = aliases.filter(([first, second]) => has(first) && has(second))
  const incomplete = aliases.flat().some(key => has(key) && !groups.some(group => group.includes(key)))
  let limit = defaultPageSize
  let offset = 0
  if (groups.length === 1) {
    const [first, second] = groups[0]
    const left = integer(object[first])
    const right = integer(object[second])
    if (first === 'from') {
      limit = right - left + 1
      offset = left
    } else {
      limit = left
      offset = first === 'pageSize' ? left * right : right
    }
  }

  // Only the explicitly configured native history route may request a larger newest-first window.
  const newestFirst = !has('reversed') || ![false, 'false', 0, '0'].includes(object.reversed)
  const maxLimit = recentHistoryWindow && ctx.method === 'GET' && offset === 0 && newestFirst ? 1000 : MAX_LIMIT
  if (incomplete || groups.length > 1 || !Number.isSafeInteger(limit) ||
      limit < 1 || limit > maxLimit || !Number.isSafeInteger(offset) ||
      offset < 0 || (offset > MAX_OFFSET && !((rankedHistory || unspentPage) && ctx.state.address?.rawAddresses.length === 1))) {
    if (/^\/wrc20\/(?:[^/]+\/)?txs\/?$/.test(ctx.path || '')) {
      ctx.status = 400
      ctx.body = {error: 'TOKEN_EVENT_PAGINATION_LIMIT'}
      return
    }
    ctx.throw(400, 'Invalid pagination')
  }

  const reversed = has('reversed') ? ![false, 'false', 0, '0'].includes(object.reversed) : undefined
  ctx.state.pagination = {limit, offset, reversed}
  await next()
}
