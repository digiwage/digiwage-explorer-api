const {Service} = require('egg')

class ContractService extends Service {
  async getContractAddresses(list) {
    const {Address} = this.app.chainlib.lib
    const chain = this.app.chain
    const {Contract} = this.ctx.model

    let result = []
    for (let item of list) {
      let rawAddress
      try {
        rawAddress = Address.fromString(item, chain)
      } catch (err) {
        this.ctx.throw(400)
      }
      let filter
      if (rawAddress.type === Address.CONTRACT) {
        filter = {address: Buffer.from(item, 'hex')}
      } else if (rawAddress.type === Address.EVM_CONTRACT) {
        filter = {addressString: item}
      } else {
        this.ctx.throw(400)
      }
      let contractResult = await Contract.findOne({
        where: filter,
        attributes: ['address', 'addressString', 'vm', 'type'],
        transaction: this.ctx.state.transaction
      })
      this.ctx.assert(contractResult, 404)
      result.push(contractResult.address)
    }
    return result
  }

  // app/model/contract-code.js's Contract.hasOne(ContractCode, {foreignKey:
  // 'contractAddress'}) association doesn't match the real contract_code
  // table at all (it's keyed by sha256sum, with no contract_address column
  // -- see doc/structure.sql), so using that association here would
  // generate SQL referencing a column that doesn't exist. Querying the
  // real column directly instead.
  async getContractBytecode(bytecodeSha256sum) {
    if (!bytecodeSha256sum) {
      return null
    }
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    // Sequelize returns this CHAR(32).BINARY attribute as a plain (binary)
    // string rather than a Buffer, unlike primary-key/where-bound columns
    // -- the sql`` helper only hex-encodes actual Buffers, so a bare string
    // here would get interpolated unquoted and silently match nothing.
    let sha256sum = Buffer.isBuffer(bytecodeSha256sum)
      ? bytecodeSha256sum
      : Buffer.from(bytecodeSha256sum, 'binary')
    let rows = await db.query(sql`
      SELECT code FROM contract_code WHERE sha256sum = ${sha256sum}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return rows.length ? rows[0].code.toString('hex') : null
  }

  async getContractSummary(contractAddress, addressIds) {
    if (process.env.DWE_PRIVATE_DEPLOYMENT === '1') {
      const {ctx} = this
      const row = await ctx.model.Contract.findOne({where:{address:contractAddress},attributes:['vm','bytecodeSha256sum'],transaction:ctx.state.transaction})
      ctx.assert(row,404)
      const [{totalReceived,totalSent},unconfirmed,transactionCount,bytecode] = await Promise.all([
        ctx.service.balance.getTotalBalanceChanges(addressIds),ctx.service.balance.getUnconfirmedBalance(addressIds),
        this.getContractTransactionCount(contractAddress,addressIds),this.getContractBytecode(row.bytecodeSha256sum)
      ])
      return {address:contractAddress.toString('hex'),addressHex:contractAddress,vm:row.vm,type:null,bytecode,
        balance:totalReceived-totalSent,totalReceived,totalSent,unconfirmed,transactionCount,wrc20Balances:[],wrc721Balances:[]}
    }

    const {Contract, Wrc20: WRC20, Wrc20Statistics: WRC20Statistics, Wrc721: WRC721} = this.ctx.model
    const {balance: balanceService, wrc20: wrc20Service, wrc721: wrc721Service} = this.ctx.service
    let contract = await Contract.findOne({
      where: {address: contractAddress},
      attributes: ['addressString', 'vm', 'type', 'bytecodeSha256sum'],
      include: [
        {
          model: WRC20,
          as: 'wrc20',
          required: false,
          attributes: ['name', 'symbol', 'decimals', 'totalSupply', 'version'],
          // statistics rows are filled by a periodic job; a token is still
          // a token before its first run
          include: [{
            model: WRC20Statistics,
            as: 'statistics',
            required: false
          }]
        },
        {
          model: WRC721,
          as: 'wrc721',
          required: false,
          attributes: ['name', 'symbol', 'totalSupply']
        }
      ],
      transaction: this.ctx.state.transaction
    })
    let [
      {totalReceived, totalSent},
      unconfirmed,
      wrc20Balances,
      wrc721Balances,
      transactionCount,
      bytecode,
      lifecycle
    ] = await Promise.all([
      balanceService.getTotalBalanceChanges(addressIds),
      balanceService.getUnconfirmedBalance(addressIds),
      wrc20Service.getAllWRC20Balances([contractAddress]),
      wrc721Service.getAllWRC721Balances([contractAddress]),
      this.getContractTransactionCount(contractAddress, addressIds),
      this.getContractBytecode(contract.bytecodeSha256sum),
      this.getContractLifecycle(contractAddress)
    ])
    return {
      address: contractAddress.toString('hex'),
      addressHex: contractAddress,
      vm: contract.vm,
      type: contract.type,
      bytecode,
      ...contract.type === 'wrc20' ? {
        wrc20: {
          name: contract.wrc20.name,
          symbol: contract.wrc20.symbol,
          decimals: contract.wrc20.decimals,
          totalSupply: contract.wrc20.totalSupply,
          version: contract.wrc20.version,
          holders: contract.wrc20.statistics ? contract.wrc20.statistics.holders : 0,
          transactions: contract.wrc20.statistics ? contract.wrc20.statistics.transactions : 0
        }
      } : {},
      ...contract.type === 'wrc721' ? {
        wrc721: {
          name: contract.wrc721.name,
          symbol: contract.wrc721.symbol,
          totalSupply: contract.wrc721.totalSupply
        }
      } : {},
      balance: totalReceived - totalSent,
      totalReceived,
      totalSent,
      unconfirmed,
      wrc20Balances,
      wrc721Balances,
      transactionCount,
      lifecycle
    }
  }

  // Creator, creation transaction and self-destruct state of a contract:
  // {creator, creatorIsContract, transactionId, outputIndex, blockHeight,
  // timestamp, approximate, destructed, destructHeight}. From the indexer's
  // contract columns when present, otherwise from the first receipt.
  async getContractLifecycle(contractAddress) {
    if (!await this.ctx.service.schema.has('contract', 'destructed')) {
      let creation = await this.ctx.service.verification.getContractCreation(contractAddress)
      return {
        creator: creation ? creation.creator : null,
        creatorIsContract: false,
        transactionId: creation ? creation.transactionId.toString('hex') : null,
        outputIndex: creation ? creation.outputIndex : null,
        blockHeight: creation ? creation.blockHeight : null,
        timestamp: creation ? creation.timestamp : null,
        approximate: false,
        destructed: null,
        destructHeight: null
      }
    }
    const {Address} = this.app.chainlib.lib
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let [row] = await db.query(sql`
      SELECT
        contract.create_height AS createHeight, contract.create_output_index AS outputIndex,
        contract.creator_type AS creatorType, contract.creator_data AS creatorData,
        contract.destructed AS destructed, contract.destruct_height AS destructHeight,
        tx.id AS transactionId, header.timestamp AS timestamp
      FROM contract
      LEFT JOIN transaction tx ON tx._id = contract.create_transaction_id
      LEFT JOIN header ON header.height = contract.create_height
      WHERE contract.address = ${contractAddress}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    if (!row) {
      return null
    }
    let creator = null
    let creatorIsContract = false
    if (row.creatorData && row.creatorType != null) {
      if (row.creatorType >= db.Address.parseType('contract')) {
        creator = row.creatorData.toString('hex')
        creatorIsContract = true
      } else {
        try {
          creator = new Address({
            type: db.Address.getType(row.creatorType),
            data: row.creatorData,
            chain: this.app.chain
          }).toString()
        } catch (err) {}
      }
    }
    let mempool = row.createHeight === 0xffffffff
    return {
      creator,
      creatorIsContract,
      transactionId: row.transactionId ? row.transactionId.toString('hex') : null,
      outputIndex: row.transactionId ? row.outputIndex : null,
      blockHeight: row.createHeight == null || mempool ? null : row.createHeight,
      timestamp: row.createHeight == null || mempool ? null : row.timestamp,
      // contracts created by a contract are found through their first log
      approximate: creatorIsContract,
      destructed: Boolean(row.destructed),
      destructHeight: row.destructed && row.destructHeight != null ? row.destructHeight : null
    }
  }

  async getContractTransactionCount(contractAddress, addressIds) {
    const TransferABI = this.app.chainlib.lib.Solidity.wrc20ABIs.find(abi => abi.name === 'Transfer')
    const db = this.ctx.model
    let {sql} = this.ctx.helper
    let topic = Buffer.concat([Buffer.alloc(12), contractAddress])
    let [{count}] = await db.query(sql`
      SELECT COUNT(*) AS count FROM (
        SELECT transaction_id FROM balance_change
        WHERE address_id IN ${addressIds} AND ${this.ctx.service.block.getRawBlockFilter()}
        UNION
        SELECT transaction_id FROM evm_receipt
        WHERE contract_address = ${contractAddress} AND ${this.ctx.service.block.getRawBlockFilter()}
        UNION
        SELECT receipt.transaction_id AS transaction_id FROM evm_receipt receipt, evm_receipt_log log
        WHERE log.receipt_id = receipt._id AND log.address = ${contractAddress}
          AND ${this.ctx.service.block.getRawBlockFilter('receipt.block_height')}
        UNION
        SELECT receipt.transaction_id AS transaction_id FROM evm_receipt receipt, evm_receipt_log log, contract
        WHERE log.receipt_id = receipt._id
          AND ${this.ctx.service.block.getRawBlockFilter('receipt.block_height')}
          AND contract.address = log.address AND contract.type IN ('wrc20', 'wrc721')
          AND log.topic1 = ${TransferABI.id}
          AND (log.topic2 = ${topic} OR log.topic3 = ${topic})
          AND (
            (contract.type = 'wrc20' AND log.topic3 IS NOT NULL AND log.topic4 IS NULL)
            OR (contract.type = 'wrc721' AND log.topic4 IS NOT NULL)
          )
      ) list
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return count
  }

  async getContractTransactions(contractAddress, addressIds) {
    const TransferABI = this.app.chainlib.lib.Solidity.wrc20ABIs.find(abi => abi.name === 'Transfer')
    const db = this.ctx.model
    let {sql} = this.ctx.helper
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'
    let topic = Buffer.concat([Buffer.alloc(12), contractAddress])
    let totalCount = await this.getContractTransactionCount(contractAddress, addressIds)
    let transactions = await db.query(sql`
      SELECT tx.id AS id FROM (
        SELECT block_height, index_in_block, _id FROM (
          SELECT block_height, index_in_block, transaction_id AS _id FROM balance_change
          WHERE address_id IN ${addressIds} AND ${this.ctx.service.block.getRawBlockFilter()}
          UNION
          SELECT block_height, index_in_block, transaction_id AS _id FROM evm_receipt
          WHERE contract_address = ${contractAddress} AND ${this.ctx.service.block.getRawBlockFilter()}
          UNION
          SELECT receipt.block_height AS block_height, receipt.index_in_block AS index_in_block, receipt.transaction_id AS _id
          FROM evm_receipt receipt, evm_receipt_log log
          WHERE log.receipt_id = receipt._id AND log.address = ${contractAddress}
            AND ${this.ctx.service.block.getRawBlockFilter('receipt.block_height')}
          UNION
          SELECT receipt.block_height AS block_height, receipt.index_in_block AS index_in_block, receipt.transaction_id AS _id
          FROM evm_receipt receipt, evm_receipt_log log, contract
          WHERE log.receipt_id = receipt._id
            AND ${this.ctx.service.block.getRawBlockFilter('receipt.block_height')}
            AND contract.address = log.address AND contract.type IN ('wrc20', 'wrc721')
            AND log.topic1 = ${TransferABI.id}
            AND (log.topic2 = ${topic} OR log.topic3 = ${topic})
            AND (
              (contract.type = 'wrc20' AND log.topic3 IS NOT NULL AND log.topic4 IS NULL)
              OR (contract.type = 'wrc721' AND log.topic4 IS NOT NULL)
            )
        ) list
        ORDER BY block_height ${{raw: order}}, index_in_block ${{raw: order}}, _id ${{raw: order}}
        LIMIT ${offset}, ${limit}
      ) list, transaction tx
      WHERE tx._id = list._id
      ORDER BY list.block_height ${{raw: order}}, list.index_in_block ${{raw: order}}, list._id ${{raw: order}}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction}).map(({id}) => id)
    return {totalCount, transactions}
  }

  async getContractBasicTransactionCount(contractAddress) {
    const {EvmReceipt: EVMReceipt} = this.ctx.model
    return await EVMReceipt.count({
      where: {
        contractAddress,
        ...this.ctx.service.block.getBlockFilter()
      },
      transaction: this.ctx.state.transaction
    })
  }

  // Chain-wide feed of every contract call/create (every row in
  // evm_receipt), not scoped to one contract -- same shape as
  // getContractBasicTransactions below, just without the contractAddress
  // filter, plus the contract's address string so a mixed list of
  // different contracts is still readable.
  async getAllContractTransactionCount() {
    const {EvmReceipt: EVMReceipt} = this.ctx.model
    return await EVMReceipt.count({
      where: this.ctx.service.block.getBlockFilter(),
      transaction: this.ctx.state.transaction
    })
  }

  async getAllContractTransactions() {
    const {Address, OutputScript} = this.app.chainlib.lib
    const {
      Header, Transaction, TransactionOutput, Contract, EvmReceipt: EVMReceipt, EvmReceiptLog: EVMReceiptLog,
      where, col
    } = this.ctx.model
    const {in: $in} = this.app.Sequelize.Op
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'
    let totalCount = await this.getAllContractTransactionCount()
    let receiptIds = (await EVMReceipt.findAll({
      where: this.ctx.service.block.getBlockFilter(),
      attributes: ['_id'],
      order: [['blockHeight', order], ['indexInBlock', order], ['transactionId', order], ['outputIndex', order]],
      limit,
      offset,
      transaction: this.ctx.state.transaction
    })).map(receipt => receipt._id)
    let receipts = await EVMReceipt.findAll({
      where: {_id: {[$in]: receiptIds}},
      include: [
        {
          model: Header,
          as: 'header',
          required: false,
          attributes: ['hash', 'timestamp']
        },
        {
          model: Transaction,
          as: 'transaction',
          required: true,
          attributes: ['id']
        },
        {
          model: TransactionOutput,
          as: 'output',
          on: {
            transactionId: where(col('output.transaction_id'), '=', col('evm_receipt.transaction_id')),
            outputIndex: where(col('output.output_index'), '=', col('evm_receipt.output_index'))
          },
          required: true,
          attributes: ['scriptPubKey', 'value']
        },
        {
          model: EVMReceiptLog,
          as: 'logs',
          required: false,
          include: [{
            model: Contract,
            as: 'contract',
            required: true,
            attributes: ['addressString']
          }]
        },
        {
          model: Contract,
          as: 'contract',
          required: true,
          attributes: ['addressString', 'type']
        }
      ],
      order: [['blockHeight', order], ['indexInBlock', order], ['transactionId', order], ['outputIndex', order]],
      transaction: this.ctx.state.transaction
    })
    let transactions = receipts.map(receipt => ({
      transactionId: receipt.transaction.id,
      outputIndex: receipt.outputIndex,
      ...receipt.header ? {
        blockHeight: receipt.blockHeight,
        blockHash: receipt.header.hash,
        timestamp: receipt.header.timestamp,
        confirmations: this.app.blockchainInfo.tip.height - receipt.blockHeight + 1
      } : {confirmations: 0},
      scriptPubKey: OutputScript.fromBuffer(receipt.output.scriptPubKey),
      value: receipt.output.value,
      sender: new Address({type: receipt.senderType, data: receipt.senderData, chain: this.app.chain}),
      gasUsed: receipt.gasUsed,
      contractAddress: receipt.contractAddress.toString('hex'),
      contractAddressHex: receipt.contractAddress,
      contractAddressString: receipt.contract && receipt.contract.addressString,
      contractType: receipt.contract && receipt.contract.type,
      excepted: receipt.excepted,
      exceptedMessage: receipt.exceptedMessage,
      evmLogs: receipt.logs.sort((x, y) => x.logIndex - y.logIndex).map(log => ({
        address: log.address.toString('hex'),
        addressHex: log.address,
        topics: this.ctx.service.transaction.transformTopics(log),
        data: log.data
      }))
    }))
    return {totalCount, transactions}
  }

  async getContractBasicTransactions(contractAddress) {
    const {Address, OutputScript} = this.app.chainlib.lib
    const {
      Header, Transaction, TransactionOutput, Contract, EvmReceipt: EVMReceipt, EvmReceiptLog: EVMReceiptLog,
      where, col
    } = this.ctx.model
    const {in: $in} = this.app.Sequelize.Op
    let {limit, offset, reversed = true} = this.ctx.state.pagination
    let order = reversed ? 'DESC' : 'ASC'
    let totalCount = await this.getContractBasicTransactionCount(contractAddress)
    let receiptIds = (await EVMReceipt.findAll({
      where: {
        contractAddress,
        ...this.ctx.service.block.getBlockFilter()
      },
      attributes: ['_id'],
      order: [['blockHeight', order], ['indexInBlock', order], ['transactionId', order], ['outputIndex', order]],
      limit,
      offset,
      transaction: this.ctx.state.transaction
    })).map(receipt => receipt._id)
    let receipts = await EVMReceipt.findAll({
      where: {_id: {[$in]: receiptIds}},
      include: [
        {
          model: Header,
          as: 'header',
          required: false,
          attributes: ['hash', 'timestamp']
        },
        {
          model: Transaction,
          as: 'transaction',
          required: true,
          attributes: ['id']
        },
        {
          model: TransactionOutput,
          as: 'output',
          on: {
            transactionId: where(col('output.transaction_id'), '=', col('evm_receipt.transaction_id')),
            outputIndex: where(col('output.output_index'), '=', col('evm_receipt.output_index'))
          },
          required: true,
          attributes: ['scriptPubKey', 'value']
        },
        {
          model: EVMReceiptLog,
          as: 'logs',
          required: false,
          include: [{
            model: Contract,
            as: 'contract',
            required: true,
            attributes: ['addressString']
          }]
        },
        {
          model: Contract,
          as: 'contract',
          required: true,
          attributes: ['addressString']
        }
      ],
      order: [['blockHeight', order], ['indexInBlock', order], ['transactionId', order], ['outputIndex', order]],
      transaction: this.ctx.state.transaction
    })
    let transactions = receipts.map(receipt => ({
      transactionId: receipt.transaction.id,
      outputIndex: receipt.outputIndex,
      ...receipt.header ? {
        blockHeight: receipt.blockHeight,
        blockHash: receipt.header.hash,
        timestamp: receipt.header.timestamp,
        confirmations: this.app.blockchainInfo.tip.height - receipt.blockHeight + 1
      } : {confirmations: 0},
      scriptPubKey: OutputScript.fromBuffer(receipt.output.scriptPubKey),
      value: receipt.output.value,
      sender: new Address({type: receipt.senderType, data: receipt.senderData, chain: this.app.chain}),
      gasUsed: receipt.gasUsed,
      contractAddress: receipt.contractAddress.toString('hex'),
      contractAddressHex: receipt.contractAddress,
      excepted: receipt.excepted,
      exceptedMessage: receipt.exceptedMessage,
      evmLogs: receipt.logs.sort((x, y) => x.logIndex - y.logIndex).map(log => ({
        address: log.address.toString('hex'),
        addressHex: log.address,
        topics: this.ctx.service.transaction.transformTopics(log),
        data: log.data
      }))
    }))
    return {totalCount, transactions}
  }

  async callContract(contract, data, sender) {
    this.ctx.assert(process.env.DWE_PRIVATE_DEPLOYMENT !== '1', 503, 'Authenticated read-only execution unavailable')
    let client = new this.app.chainlib.rpc(this.app.config.indexer.rpc)
    return await client.callcontract(
      contract.toString('hex'),
      data.toString('hex'),
      ...sender == null ? [] : [sender.toString('hex')]
    )
  }

  async searchLogs({contract, topic1, topic2, topic3, topic4} = {}) {
    const {Address} = this.app.chainlib.lib
    const db = this.ctx.model
    const {Header, Transaction, EvmReceipt: EVMReceipt, EvmReceiptLog: EVMReceiptLog, Contract} = db
    const {in: $in} = this.ctx.app.Sequelize.Op
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination

    // logs carry their block height: filtering on it lets the (address,
    // block) / (address, topic1, block) / (topicN, block) indexes serve the
    // query without joining the receipts
    let blockFilter = this.ctx.service.block.getRawBlockFilter('log.block_height')
    let contractFilter = contract ? sql`log.address = ${contract}` : 'TRUE'
    let topic1Filter = topic1 ? sql`log.topic1 = ${topic1}` : 'TRUE'
    let topic2Filter = topic2 ? sql`log.topic2 = ${topic2}` : 'TRUE'
    let topic3Filter = topic3 ? sql`log.topic3 = ${topic3}` : 'TRUE'
    let topic4Filter = topic4 ? sql`log.topic4 = ${topic4}` : 'TRUE'

    let [{count: totalCount}] = await db.query(sql`
      SELECT COUNT(*) AS count FROM evm_receipt_log log
      WHERE ${blockFilter} AND ${{raw: contractFilter}}
        AND ${{raw: topic1Filter}} AND ${{raw: topic2Filter}} AND ${{raw: topic3Filter}} AND ${{raw: topic4Filter}}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.transaction})
    if (totalCount === 0) {
      return {totalCount, logs: []}
    }

    let ids = (await db.query(sql`
      SELECT log._id AS _id FROM evm_receipt_log log
      WHERE ${blockFilter} AND ${{raw: contractFilter}}
        AND ${{raw: topic1Filter}} AND ${{raw: topic2Filter}} AND ${{raw: topic3Filter}} AND ${{raw: topic4Filter}}
      ORDER BY log._id ASC
      LIMIT ${offset}, ${limit}
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.transaction})).map(log => log._id)

    let logs = await EVMReceiptLog.findAll({
      where: {_id: {[$in]: ids}},
      attributes: ['topic1', 'topic2', 'topic3', 'topic4', 'data'],
      include: [
        {
          model: EVMReceipt,
          as: 'receipt',
          required: true,
          attributes: ['transactionId', 'outputIndex', 'blockHeight', 'senderType', 'senderData'],
          include: [
            {
              model: Transaction,
              as: 'transaction',
              required: true,
              attributes: ['id'],
              include: [{
                model: Header,
                as: 'header',
                required: true,
                attributes: ['hash', 'height', 'timestamp']
              }]
            },
            {
              model: Contract,
              as: 'contract',
              required: true,
              attributes: ['address', 'addressString']
            }
          ]
        },
        {
          model: Contract,
          as: 'contract',
          required: true,
          attributes: ['address', 'addressString']
        }
      ],
      order: [['_id', 'ASC']],
      transaction: this.ctx.state.transaction
    })

    return {
      totalCount,
      logs: logs.map(log => ({
        transactionId: log.receipt.transaction.id,
        outputIndex: log.receipt.outputIndex,
        blockHeight: log.receipt.transaction.header.height,
        blockHash: log.receipt.transaction.header.hash,
        timestamp: log.receipt.transaction.header.timestamp,
        sender: new Address({type: log.receipt.senderType, data: log.receipt.senderData, chain: this.app.chain}),
        contractAddress: log.receipt.contract.address.toString('hex'),
        contractAddressHex: log.receipt.contract.address,
        address: log.contract.address.toString('hex'),
        addressHex: log.contract.address,
        topics: this.ctx.service.transaction.transformTopics(log),
        data: log.data
      }))
    }
  }

  async transformHexAddresses(addresses) {
    if (addresses.length === 0) {
      return []
    }
    const {Contract} = this.ctx.model
    const {in: $in} = this.app.Sequelize.Op
    const {Address} = this.app.chainlib.lib
    let result = addresses.map(address => Buffer.compare(address, Buffer.alloc(20)) === 0 ? null : address)

    let contracts = await Contract.findAll({
      where: {address: {[$in]: addresses.filter(address => Buffer.compare(address, Buffer.alloc(20)) !== 0)}},
      attributes: ['address', 'addressString'],
      transaction: this.ctx.state.transaction
    })
    let mapping = new Map(contracts.map(({address, addressString}) => [address.toString('hex'), addressString]))
    for (let i = 0; i < result.length; ++i) {
      if (result[i]) {
        let string = mapping.get(result[i].toString('hex'))
        if (string) {
          result[i] = {string, hex: result[i]}
        } else {
          result[i] = new Address({
            type: Address.PAY_TO_PUBLIC_KEY_HASH,
            data: result[i],
            chain: this.app.chain
          }).toString()
        }
      }
    }
    return result
  }
}

module.exports = ContractService
