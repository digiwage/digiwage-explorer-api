const path = require('path')
const Redis = require('ioredis')

const redisConfig = {
  host: 'localhost',
  port: 6379,
  password: '',
  db: 0
}

exports.keys = 'digiwage-explorer-api'

exports.security = {
  csrf: {enable: false}
}

exports.middleware = ['ratelimit']

exports.redis = {
  client: redisConfig
}

exports.ratelimit = {
  db: new Redis(redisConfig),
  headers: {
    remaining: 'Rate-Limit-Remaining',
    reset: 'Rate-Limit-Reset',
    total: 'Rate-Limit-Total',
  },
  disableHeader: false,
  errorMessage: 'Rate Limit Exceeded',
  duration: 10 * 60 * 1000,
  max: 10 * 60
}

exports.io = {
  redis: {
    ...redisConfig,
    password: undefined,
    key: 'digiwage-explorer-api-socket.io'
  },
  namespace: {
    '/': {connectionMiddleware: ['connection']}
  }
}

exports.sequelize = {
  dialect: 'mysql',
  database: 'digiwage_mainnet',
  host: 'localhost',
  port: 3306,
  username: 'digiwage',
  password: ''
}

exports.blockchain = {
  chain: 'mainnet'
}

exports.indexer = {
  path: path.resolve('..', 'digiwage-explorer-indexer'),
  port: 3001,
  rpc: {
    protocol: 'http',
    host: 'localhost',
    port: 3889,
    user: 'user',
    password: 'password'
  }
}

exports.cmcAPIKey = null

// Request bodies: contract verification submits whole source trees
exports.bodyParser = {
  jsonLimit: '3mb',
  formLimit: '3mb'
}

// Skip the periodic rewrites of rich_list / wrc20_statistics (for a second,
// read-only instance sharing a database with the instance that maintains them)
exports.disableTableUpdates = false

// Contract source verification
exports.verification = {
  // compiler binaries are cached here, downloaded on first use
  compilerDir: path.resolve(__dirname, '..', 'run', 'solc'),
  compilerListURL: 'https://binaries.soliditylang.org/bin/list.json',
  compilerBaseURL: 'https://binaries.soliditylang.org/bin/',
  minCompilerVersion: '0.4.11',
  // least recently used binaries beyond this count are removed
  maxCachedCompilers: 20,
  maxCompilerBytes: 64 * 1024 * 1024,
  // limits of one verification request
  maxSourceBytes: 2 * 1024 * 1024,
  maxSourceFiles: 400,
  compileTimeout: 90 * 1000,
  compileMemoryMB: 1536,
  // concurrent compilations per API worker; further requests get 503
  maxConcurrent: 1,
  // per IP
  ratelimit: {duration: 10 * 60 * 1000, max: 10}
}

// CSV exports
exports.csvExport = {
  maxRows: 5000,
  // per IP
  ratelimit: {duration: 10 * 60 * 1000, max: 20}
}

// Incremental per-day statistics (/stats/daily-*): settled days computed
// per update cycle (every 2 minutes); bounds the backfill work of one cycle
exports.statistics = {
  daysPerRun: 60
}

// The API listens on localhost only; the explorer UI (behind nginx, which sets
// X-Forwarded-For to the visitor's address) is its one proxy hop.
exports.proxy = true
exports.maxIpsCount = 1
