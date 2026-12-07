const path = require('path')

const CHAIN = Symbol('blockchain.chain')

module.exports = {
  get chain() {
    this[CHAIN] = this[CHAIN] || this.chainlib.lib.Chain.get(this.config.blockchain.chain)
    return this[CHAIN]
  },
  get chainlib() {
    return {
      lib: require(path.resolve(this.config.indexer.path, 'lib')),
      rpc: require(path.resolve(this.config.indexer.path, 'rpc'))
    }
  }
}
