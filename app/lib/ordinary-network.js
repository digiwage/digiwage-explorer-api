'use strict'
// Ordinary full-index deployments share one capability policy. Observer/journal
// workers are separate, explicitly selected operating modes, not a testnet fork.
const supported = name => name === 'digiwage' || name === 'dwtestnet2026'
const native = name => supported(name) && process.env.DWE_PRIVATE_DEPLOYMENT !== '1'
const genesis = chain => {
  if (!chain || !supported(chain.name) || typeof chain.genesisHash !== 'string' || !/^[0-9a-f]{64}$/.test(chain.genesisHash)) {
    throw new Error('Unsupported canonical network identity')
  }
  return chain.genesisHash
}
module.exports = {supported, native, genesis}
