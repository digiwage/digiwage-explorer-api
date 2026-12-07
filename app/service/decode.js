const {Service} = require('egg')
const abiLib = require('../lib/abi')

class DecodeService extends Service {
  // ABI and display name of every given contract (Buffers), keyed by hex
  // address: verified source first, else the standard token interface.
  async getInterfaces(addresses) {
    const {Contract, VerifiedContract, Drc20: QRC20, Drc721: QRC721} = this.ctx.model
    const {in: $in} = this.app.Sequelize.Op
    let result = new Map()
    let unique = [...new Set(addresses.map(address => address.toString('hex')))].map(hex => Buffer.from(hex, 'hex'))
    if (unique.length === 0) {
      return result
    }
    let transaction = this.ctx.state.transaction
    let [contracts, verified, qrc20, qrc721] = await Promise.all([
      Contract.findAll({where: {address: {[$in]: unique}}, attributes: ['address', 'type'], transaction}),
      VerifiedContract.findAll({where: {contractAddress: {[$in]: unique}}, attributes: ['contractAddress', 'name', 'abi']}),
      QRC20.findAll({where: {contractAddress: {[$in]: unique}}, attributes: ['contractAddress', 'name', 'symbol', 'decimals'], transaction}),
      QRC721.findAll({where: {contractAddress: {[$in]: unique}}, attributes: ['contractAddress', 'name', 'symbol'], transaction})
    ])
    for (let contract of contracts) {
      let type = {qrc20: 'drc20', qrc721: 'drc721'}[contract.type] || contract.type || null
      result.set(contract.address.toString('hex'), {
        type,
        name: null,
        token: null,
        source: abiLib.standardABIs[type] ? type : null,
        interface: abiLib.standardABIs[type] ? abiLib.createInterface(abiLib.standardABIs[type]) : null
      })
    }
    for (let token of qrc20) {
      let item = result.get(token.contractAddress.toString('hex'))
      if (item) item.token = {name: token.name, symbol: token.symbol, decimals: token.decimals}
    }
    for (let token of qrc721) {
      let item = result.get(token.contractAddress.toString('hex'))
      if (item) item.token = {name: token.name, symbol: token.symbol}
    }
    for (let row of verified) {
      let item = result.get(row.contractAddress.toString('hex'))
      let iface = null
      try {
        iface = abiLib.createInterface(JSON.parse(row.abi))
      } catch (err) {}
      if (item) {
        item.name = row.name
        if (iface) {
          item.source = 'verified'
          item.interface = iface
        }
      }
    }
    return result
  }

  decodeCall(known, data) {
    let method = known && known.interface ? abiLib.decodeCall(known.interface, data) : null
    if (method) {
      return {abiSource: known.source, method}
    }
    method = abiLib.decodeCallWithTable(data)
    return {abiSource: method ? 'builtin' : null, method}
  }

  decodeLog(known, topics, data) {
    let event = known && known.interface ? abiLib.decodeLog(known.interface, topics, data) : null
    if (event) {
      return {abiSource: known.source, event}
    }
    event = abiLib.decodeLogWithTable(topics, data)
    return {abiSource: event ? 'builtin' : null, event}
  }

  // transaction: result of service.transaction.getTransaction()
  async decodeTransaction(transaction) {
    const {OutputScript} = this.app.qtuminfo.lib
    const createTypes = [OutputScript.EVM_CONTRACT_CREATE, OutputScript.EVM_CONTRACT_CREATE_SENDER]
    const callTypes = [OutputScript.EVM_CONTRACT_CALL, OutputScript.EVM_CONTRACT_CALL_SENDER]

    let outputs = []
    let addresses = []
    for (let [outputIndex, output] of transaction.outputs.entries()) {
      let script
      try {
        script = OutputScript.fromBuffer(output.scriptPubKey)
      } catch (err) {
        continue
      }
      let isCreate = createTypes.includes(script.type)
      if (!isCreate && !callTypes.includes(script.type)) {
        continue
      }
      let receipt = output.evmReceipt || null
      let contractAddress = null
      if (receipt) {
        contractAddress = receipt.contractAddressHex
      } else if (!isCreate) {
        contractAddress = script.contract
      }
      if (contractAddress) addresses.push(contractAddress)
      if (receipt) addresses.push(...receipt.logs.map(log => log.addressHex))
      outputs.push({outputIndex, output, script, isCreate, receipt, contractAddress})
    }
    let interfaces = await this.getInterfaces(addresses)

    let calls = []
    for (let {outputIndex, output, script, isCreate, receipt, contractAddress} of outputs) {
      let hex = contractAddress && contractAddress.toString('hex')
      let known = hex ? interfaces.get(hex) : null
      let byteCode = script.byteCode || Buffer.alloc(0)
      let call = {
        outputIndex,
        type: isCreate ? 'create' : 'call',
        contractAddress: hex,
        contractName: known ? known.name : null,
        contractType: known ? known.type : null,
        token: known ? known.token : null,
        value: output.value.toString(),
        gasLimit: script.gasLimit,
        gasPrice: script.gasPrice,
        input: byteCode.toString('hex'),
        selector: !isCreate && byteCode.length >= 4 ? byteCode.slice(0, 4).toString('hex') : null,
        abiSource: null,
        method: null
      }
      if (!isCreate) {
        Object.assign(call, this.decodeCall(known, byteCode))
      }
      call.receipt = receipt ? {
        sender: receipt.sender,
        gasUsed: receipt.gasUsed,
        excepted: receipt.excepted,
        exceptedMessage: receipt.exceptedMessage
      } : null
      call.logs = (receipt ? receipt.logs : []).map((log, logIndex) => {
        let address = log.addressHex.toString('hex')
        let emitter = interfaces.get(address)
        return {
          logIndex,
          address,
          contractName: emitter ? emitter.name : null,
          contractType: emitter ? emitter.type : null,
          token: emitter ? emitter.token : null,
          topics: log.topics.map(topic => topic.toString('hex')),
          data: log.data.toString('hex'),
          ...this.decodeLog(emitter, log.topics, log.data)
        }
      })
      calls.push(call)
    }
    return {
      id: transaction.id.toString('hex'),
      blockHeight: transaction.block ? transaction.block.height : null,
      calls
    }
  }
}

module.exports = DecodeService
