'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync(
  path.join(__dirname, '..', 'agent.js'), 'utf8'
)

const start = source.indexOf(
  '  let lastTipHash = Buffer.alloc(0)'
)

const end = source.indexOf(
  '  setInterval(updateStatistics,', start
)

assert.ok(start >= 0 && end > start)

const schedulingSource = source.slice(start, end)

const otherStatistics = [
  'update-wrc20-statistics',
  'update-daily-transactions',
  'update-block-interval',
  'update-address-growth',
  'update-chart-statistics'
]

function harness() {
  let now = 0
  const messages = []

  const context = vm.createContext({
    Buffer,
    Date: {now: () => now},
    tip: null,
    process: {env: {}},
    agent: {
      messenger: {
        sendRandom: name => messages.push(name)
      }
    }
  })

  vm.runInContext(schedulingSource, context)

  return {
    tick(minutes, hash) {
      now = minutes * 60 * 1000
      context.tip = hash === null
        ? null
        : {hash: Buffer.from(hash)}

      messages.length = 0
      vm.runInContext('updateStatistics()', context)

      return [...messages]
    },

    privateMode(enabled) {
      context.process.env.DWE_PRIVATE_DEPLOYMENT =
        enabled ? '1' : '0'
    }
  }
}

test('rich-list calculation is deferred at startup', () => {
  const h = harness()
  assert.deepEqual(h.tick(0, 'a'), otherStatistics)
})

test('no rich-list dispatch before 15 minutes', () => {
  const h = harness()
  h.tick(0, 'a')
  assert.deepEqual(h.tick(14, 'b'), otherStatistics)
})

test('rich-list dispatch is permitted after 15 minutes', () => {
  const h = harness()
  h.tick(0, 'a')

  assert.deepEqual(h.tick(15, 'b'), [
    'update-richlist',
    ...otherStatistics
  ])
})

test('subsequent dispatches respect the minimum interval', () => {
  const h = harness()
  h.tick(0, 'a')
  h.tick(15, 'b')

  assert.deepEqual(h.tick(29, 'c'), otherStatistics)

  assert.deepEqual(h.tick(30, 'd'), [
    'update-richlist',
    ...otherStatistics
  ])
})

test('unchanged blockchain tip does not trigger statistics', () => {
  const h = harness()
  h.tick(0, 'a')
  assert.deepEqual(h.tick(20, 'a'), [])
})

test('missing blockchain tip does not trigger statistics', () => {
  const h = harness()
  assert.deepEqual(h.tick(20, null), [])
})

test('private deployment does not dispatch statistics', () => {
  const h = harness()
  h.privateMode(true)
  assert.deepEqual(h.tick(20, 'a'), [])
})

test('normal two-minute polling produces a 16-minute interval', () => {
  const h = harness()
  const dispatched = []

  for (let minute = 0; minute <= 48; minute += 2) {
    if (h.tick(minute, String(minute))
      .includes('update-richlist')) {
      dispatched.push(minute)
    }
  }

  assert.deepEqual(dispatched, [16, 32, 48])
})
