const {io: SocketClient} = require('socket.io-client')

module.exports = function(agent) {
  let tip = null
  let socket

  agent.messenger.on('egg-ready', () => {
    if (agent.config.blockchain.chain === 'digiwage' && process.env.DWE_PRIVATE_DEPLOYMENT === '1') return
    socket = SocketClient(`http://127.0.0.1:${agent.config.indexer.port}`)
    socket.on('tip', newTip => {
      tip = newTip
      agent.messenger.sendToApp('block-tip', tip)
      agent.messenger.sendRandom('socket/block-tip', tip)
    })
    socket.on('block', block => {
      tip = block
      agent.messenger.sendToApp('new-block', block)
      if (process.env.DWE_PRIVATE_DEPLOYMENT !== '1') {
        agent.messenger.sendRandom('update-stakeweight')
        agent.messenger.sendRandom('update-dgpinfo')
      }
      agent.messenger.sendRandom('socket/block-tip', block)
    })
    socket.on('reorg', block => {
      tip = block
      agent.messenger.sendToApp('reorg-to-block', block)
      agent.messenger.sendRandom('socket/reorg/block-tip', block)
    })
    socket.on('mempool-transaction', id => {
      if (id) {
        agent.messenger.sendRandom('socket/mempool-transaction', id)
      }
    })
  })

  agent.beforeClose(() => { if (socket) socket.close() })

  let lastTipHash = Buffer.alloc(0)
  const richListIntervalMs = 15 * 60 * 1000
  let lastRichListDispatch = Date.now()
  function updateStatistics() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') return
    if (tip && Buffer.compare(lastTipHash, tip.hash) !== 0) {
      if (Date.now() - lastRichListDispatch >= richListIntervalMs) {
        agent.messenger.sendRandom('update-richlist')
        lastRichListDispatch = Date.now()
      }
      agent.messenger.sendRandom('update-wrc20-statistics')
      agent.messenger.sendRandom('update-daily-transactions')
      agent.messenger.sendRandom('update-block-interval')
      agent.messenger.sendRandom('update-address-growth')
      agent.messenger.sendRandom('update-chart-statistics')
      lastTipHash = tip.hash
    }
  }

  setInterval(updateStatistics, 2 * 60 * 1000).unref()

  agent.messenger.on('blockchain-info', () => {
    if (tip) agent.messenger.sendToApp('blockchain-info', {tip})
  })

  agent.messenger.on('egg-ready', () => {
    if (agent.config.blockchain.chain === 'digiwage' && process.env.DWE_PRIVATE_DEPLOYMENT === '1') return
    let interval = setInterval(() => {
      if (tip) {
        agent.messenger.sendToApp('blockchain-info', {tip})
        clearInterval(interval)
        updateStatistics()
      }
    }, 250)
    if (process.env.DWE_PRIVATE_DEPLOYMENT !== '1') {
      agent.messenger.sendRandom('update-stakeweight')
      agent.messenger.sendRandom('update-feerate')
      agent.messenger.sendRandom('update-dgpinfo')
    }
  })
}
