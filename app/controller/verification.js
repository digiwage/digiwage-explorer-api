const {Controller} = require('egg')

class VerificationController extends Controller {
  async verify() {
    const {ctx} = this
    const {VerificationError} = ctx.service.verification.constructor
    try {
      let {match, warnings} = await ctx.service.verification.verify(ctx.state.contract, ctx.request.body)
      ctx.body = {
        status: 'verified',
        address: ctx.state.contract.contractAddress.toString('hex'),
        matchType: match,
        warnings
      }
    } catch (err) {
      if (!(err instanceof VerificationError)) {
        throw err
      }
      ctx.status = err.status
      ctx.body = {status: 'error', code: err.code, message: err.message, ...err.details}
    }
  }

  async source() {
    const {ctx} = this
    let {contractAddress} = ctx.state.contract
    let verification = await ctx.service.verification.getVerification(contractAddress)
    if (verification) {
      ctx.body = {address: contractAddress.toString('hex'), verified: true, ...verification}
      return
    }
    let [similar, code] = await Promise.all([
      ctx.service.verification.getSimilarVerifiedContract(contractAddress),
      ctx.service.verification.getOnchainCode(contractAddress)
    ])
    ctx.body = {
      address: contractAddress.toString('hex'),
      verified: false,
      // another verified contract with identical runtime code, if any
      similar,
      // compiler version recorded in the bytecode metadata, as a hint
      onchainCompilerVersion: code ? ctx.service.verification.extractCompilerVersion(code) : null
    }
  }

  async abi() {
    const {ctx} = this
    let {contractAddress, type} = ctx.state.contract
    let {source, name, abi} = await ctx.service.verification.getABI(contractAddress, type)
    ctx.body = {address: contractAddress.toString('hex'), source, name, abi}
  }

  async list() {
    const {ctx} = this
    ctx.assert(ctx.state.pagination.limit <= 100, 400)
    ctx.body = await ctx.service.verification.listVerifiedContracts()
  }

  async compilers() {
    const {ctx} = this
    const {VerificationError} = ctx.service.verification.constructor
    try {
      let list = await ctx.service.verification.getCompilerList()
      ctx.body = {
        compilers: list.map(item => item.version),
        evmVersions: ctx.service.verification.evmVersions,
        limits: {
          maxSourceBytes: this.app.config.verification.maxSourceBytes,
          maxSourceFiles: this.app.config.verification.maxSourceFiles
        }
      }
    } catch (err) {
      if (!(err instanceof VerificationError)) {
        throw err
      }
      ctx.status = err.status
      ctx.body = {status: 'error', code: err.code, message: err.message}
    }
  }
}

module.exports = VerificationController
