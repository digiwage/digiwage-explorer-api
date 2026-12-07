const {Subscription} = require('egg')

class UpdatePriceSubscription extends Subscription {
  static get schedule() {
    return {
      cron: '0 * * * *',
      type: 'worker'
    }
  }

  async subscribe() {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') return
    let price = await this.ctx.service.misc.getPrices()
    await this.app.redis.hset(this.app.name, 'qtum-price', JSON.stringify(price))
    this.app.io.of('/').to('coin')
      .emit('qtum-price', price)
  }
}

module.exports = UpdatePriceSubscription
