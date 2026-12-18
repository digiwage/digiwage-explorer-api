if (process.env.DWE_NATIVE_DEPLOYMENT === '1') {
  if (process.env.DWE_PRIVATE_DEPLOYMENT === '1' || process.env.DWE_CLASSIC_TESTNET === '1') throw Error('Conflicting deployment modes')
  const p = require('node:path')
  const indexerPath = process.env.DWE_INDEXER_PATH
  if (!indexerPath || !p.isAbsolute(indexerPath)) throw Error('Absolute DWE_INDEXER_PATH required')
  const config = require(p.join(indexerPath,'lib/native-config'))
  Object.assign(exports,config.api(config.load(),indexerPath))
  exports.httpclient = {useHttpClientNext:true}
  exports.security = {csrf:{enable:false}}
} else if (process.env.DWE_PRIVATE_DEPLOYMENT === '1' && !process.env.CREDENTIALS_DIRECTORY) {
  // Mainnet private legacy checkpoint configuration. No credential defaults.
  'use strict'
  const assert = require('node:assert/strict')
  const fs = require('node:fs')
  const path = require('node:path')
  assert(process.env.DWE_PRIVATE_DEPLOYMENT === '1', 'HOLD_API_PRIVATE_NETWORK')
  const c = JSON.parse(fs.readFileSync('/run/secrets/mainnet_api', 'utf8'))
  assert(c && Object.keys(c).sort().join(',') === 'dbPassword,keys,redisPassword', 'HOLD_API_SECRET_SHAPE')
  for (const k of ['dbPassword','keys','redisPassword']) assert(typeof c[k] === 'string' && /^[a-f0-9]{64}$/.test(c[k]), 'HOLD_API_SECRET_FORMAT')
  exports.httpclient = {useHttpClientNext: true}
  exports.keys = c.keys
  exports.security = {csrf: {enable:false}}
  exports.middleware = ['historyAvailability', 'requestPolicy', 'ratelimit']
  exports.requestPolicy = {publicOrigin: null, genesis: require('../../indexer/config/mainnet-history-profile.json').genesis}
  exports.redis = {client:{host:'redis',port:6379,password:c.redisPassword,db:0}}
  exports.sequelize = {dialect:'mysql',database:'dw_explorer3_main_000009f854e7',host:'mysql',port:3306,username:'dwe3m_api',password:c.dbPassword,pool:{max:4,min:0,acquire:15000,idle:10000}}
  exports.blockchain = {chain:'digiwage'}
  exports.indexer = {path:path.resolve(__dirname,'../../indexer'),port:1,rpc:{host:'127.0.0.1',port:1}}
  exports.proxy = false
  exports.cluster = {listen:{hostname:'0.0.0.0',port:7002}}
  exports.rundir = '/run/dwe-api/run'
  exports.logger = {dir:'/run/dwe-api/logs'}
} else {
  exports.httpclient = {useHttpClientNext: true}

  const path = require('path')

  const fs = require('fs')
  const deployment = process.env.CREDENTIALS_DIRECTORY
    ? JSON.parse(fs.readFileSync(path.join(process.env.CREDENTIALS_DIRECTORY, 'api.json'), 'utf8'))
    : null

  if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
    const assert = require('node:assert/strict')
    const secret = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
    assert(deployment?.chain === 'dwtestnet' && deployment.port === 18421, 'HOLD_API_PRIVATE_NETWORK')
    assert(deployment.database?.host === '127.0.0.1' && deployment.database.port === 18425 &&
      deployment.database.database === 'dw_explorer3_test_000009c2139d' && deployment.database.username === 'dwe3n_api' &&
      secret(deployment.database.password), 'HOLD_API_DATABASE_IDENTITY')
    assert(deployment.redis?.host === '127.0.0.1' && deployment.redis.port === 18423 &&
      deployment.redis.username === 'default' && secret(deployment.redis.password), 'HOLD_API_REDIS_IDENTITY')
    assert(deployment.indexer?.port === 18420 && deployment.indexer.path === path.resolve(__dirname, '../../indexer') &&
      deployment.indexer.rpc?.host === '127.0.0.1' && deployment.indexer.rpc.port === 1 &&
      deployment.stateDirectory === path.resolve(__dirname, '../../../api-state') && secret(deployment.keys), 'HOLD_API_PRIVATE_IDENTITY')
  }

  const redisConfig = deployment?.redis || {
    host: 'localhost',
    port: 6379,
    password: '',
    db: 0
  }

  exports.keys = deployment?.keys || 'digiwage-explorer-api'

  exports.security = {
    csrf: {enable: false}
  }

  exports.middleware = deployment ? ['historyAvailability', 'requestPolicy', 'ratelimit'] : ['historyAvailability', 'ratelimit']
  if (deployment) exports.requestPolicy = {publicOrigin: deployment.publicOrigin, genesis: require('../../indexer/lib/new-testnet-profile.json').genesis}

  exports.redis = {
    client: redisConfig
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

  if (deployment) {
    Object.assign(exports.sequelize, deployment.database)
    exports.sequelize.pool = {max: 4, min: 0, acquire: 15000, idle: 10000}
    exports.blockchain.chain = deployment.chain
    exports.indexer = deployment.indexer
    exports.proxy = false
    exports.cluster = {listen: {hostname: '127.0.0.1', port: deployment.port}}
    exports.rundir = path.join(deployment.stateDirectory || '/var/lib/dwe3-newtestnet/api', 'run')
    exports.logger = {dir: path.join(deployment.stateDirectory || '/var/lib/dwe3-newtestnet/api', 'logs')}
  } else {
    // The API listens on localhost only; the explorer UI (behind nginx, which sets
    // X-Forwarded-For to the visitor's address) is its one proxy hop.
    exports.proxy = true
    exports.maxIpsCount = 1
  }
}

const path = require('path')

if (process.env.DWE_CLASSIC_TESTNET === '1') {
  exports.middleware = [...exports.middleware, 'classicTestnetIdentity']
}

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

if (exports.nativeDeployment) exports.verification.compilerDir = path.join(path.dirname(exports.rundir),'solc')
