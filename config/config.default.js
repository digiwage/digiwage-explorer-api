if (process.env.DWE_PRIVATE_DEPLOYMENT === '1' && !process.env.CREDENTIALS_DIRECTORY) {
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
  exports.middleware = ['requestPolicy','ratelimit']
  exports.requestPolicy = {publicOrigin: null, genesis: require('../../indexer/config/mainnet-history-profile.json').genesis}
  exports.redis = {client:{host:'redis',port:6379,password:c.redisPassword,db:0}}
  exports.sequelize = {dialect:'mysql',database:'dw_explorer3_main_000009f854e7',host:'mysql',port:3306,username:'dwe3m_api',password:c.dbPassword,pool:{max:4,min:0,acquire:15000,idle:10000}}
  exports.qtum = {chain:'digiwage'}
  exports.qtuminfo = {path:path.resolve(__dirname,'../../indexer'),port:1,rpc:{host:'127.0.0.1',port:1}}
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

  exports.keys = deployment?.keys || 'qtuminfo-api'

  exports.security = {
    csrf: {enable: false}
  }

  exports.middleware = deployment ? ['requestPolicy', 'ratelimit'] : ['ratelimit']
  if (deployment) exports.requestPolicy = {publicOrigin: deployment.publicOrigin, genesis: require('../../indexer/lib/new-testnet-profile.json').genesis}

  exports.redis = {
    client: redisConfig
  }

  exports.sequelize = {
    dialect: 'mysql',
    database: 'qtum_mainnet',
    host: 'localhost',
    port: 3306,
    username: 'qtum',
    password: ''
  }

  exports.qtum = {
    chain: 'mainnet'
  }

  exports.qtuminfo = {
    path: path.resolve('..', 'qtuminfo'),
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
    exports.qtum.chain = deployment.chain
    exports.qtuminfo = deployment.indexer
    exports.proxy = false
    exports.cluster = {listen: {hostname: '127.0.0.1', port: deployment.port}}
    exports.rundir = path.join(deployment.stateDirectory || '/var/lib/dwe3-newtestnet/api', 'run')
    exports.logger = {dir: path.join(deployment.stateDirectory || '/var/lib/dwe3-newtestnet/api', 'logs')}
  }
}
