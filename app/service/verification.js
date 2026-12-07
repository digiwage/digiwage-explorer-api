const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const {fork} = require('child_process')
const {Service} = require('egg')
const bytecode = require('../lib/bytecode')
const abiLib = require('../lib/abi')

const VERSION_PATTERN = /^v\d+\.\d+\.\d+\+commit\.[0-9a-f]{8}$/
const COMPILER_FILE_PATTERN = /^soljson-v\d+\.\d+\.\d+\+commit\.[0-9a-f]{8}\.js$/
const EVM_VERSIONS = [
  'homestead', 'tangerineWhistle', 'spuriousDragon', 'byzantium', 'constantinople', 'petersburg',
  'istanbul', 'berlin', 'london', 'paris', 'shanghai', 'cancun', 'prague', 'osaka'
]
const OUTPUT_SELECTION = [
  'abi',
  'evm.bytecode.object', 'evm.bytecode.linkReferences',
  'evm.deployedBytecode.object', 'evm.deployedBytecode.linkReferences', 'evm.deployedBytecode.immutableReferences'
]

// per API worker
let runningCompilations = 0
const pendingDownloads = new Map()

class VerificationError extends Error {
  constructor(status, code, message, details = {}) {
    super(message)
    this.status = status
    this.code = code
    this.details = details
  }
}

function compareVersions(x, y) {
  let a = x.split('.').map(Number)
  let b = y.split('.').map(Number)
  for (let i = 0; i < 3; ++i) {
    if (a[i] !== b[i]) return a[i] - b[i]
  }
  return 0
}

// Source unit names are only ever used as keys of the compiler input and
// stored as text; they never reach the file system. Still refuse anything
// that looks like an attempt to escape a directory or to name a URL.
function isSafeSourcePath(name) {
  if (typeof name !== 'string' || name.length === 0 || name.length > 255) {
    return false
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(name) || name.startsWith('/') || /^[a-z][a-z0-9+.-]*:\/\//i.test(name)) {
    return false
  }
  return !name.split('/').some(segment => segment === '..')
}

function isPlainObject(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

class VerificationService extends Service {
  get options() {
    return this.app.config.verification
  }

  get evmVersions() {
    return EVM_VERSIONS
  }

  extractCompilerVersion(code) {
    try {
      return bytecode.extractCompilerVersion(code)
    } catch (err) {
      return null
    }
  }

  // Supported compiler releases, newest first:
  // [{version: 'v0.8.26+commit.8a97fa7a', path, sha256}]
  async getCompilerList() {
    const key = `${this.app.name}:solc-list`
    let cached = await this.app.redis.get(key)
    if (cached) {
      return JSON.parse(cached)
    }
    let {compilerDir, compilerListURL, minCompilerVersion} = this.options
    let listFile = path.join(compilerDir, 'list.json')
    let list
    try {
      let response = await this.ctx.curl(compilerListURL, {dataType: 'json', timeout: 20000, followRedirect: true})
      if (response.status !== 200 || !Array.isArray(response.data.builds)) {
        throw new Error(`unexpected response ${response.status}`)
      }
      list = response.data.builds
        .filter(build => !build.prerelease
          && typeof build.longVersion === 'string' && VERSION_PATTERN.test(`v${build.longVersion}`)
          && COMPILER_FILE_PATTERN.test(build.path)
          && compareVersions(build.version, minCompilerVersion) >= 0
        )
        .map(build => ({version: `v${build.longVersion}`, path: build.path, sha256: String(build.sha256).replace(/^0x/, '')}))
        .reverse()
      await fs.promises.mkdir(compilerDir, {recursive: true})
      await fs.promises.writeFile(`${listFile}.${process.pid}.tmp`, JSON.stringify(list))
      await fs.promises.rename(`${listFile}.${process.pid}.tmp`, listFile)
      await this.app.redis.set(key, JSON.stringify(list), 'EX', 6 * 3600)
    } catch (err) {
      this.ctx.logger.warn('fetching compiler list failed: %s', err.message)
      try {
        list = JSON.parse(await fs.promises.readFile(listFile, 'utf8'))
        await this.app.redis.set(key, JSON.stringify(list), 'EX', 600)
      } catch (err) {
        throw new VerificationError(503, 'compiler-list-unavailable', 'The compiler list is temporarily unavailable')
      }
    }
    return list
  }

  // Path of the compiler binary on disk, downloading it on first use.
  async ensureCompiler(entry) {
    let {compilerDir, compilerBaseURL, maxCompilerBytes} = this.options
    if (!COMPILER_FILE_PATTERN.test(entry.path)) {
      throw new VerificationError(400, 'invalid-compiler', 'Unsupported compiler version')
    }
    let file = path.join(compilerDir, entry.path)
    try {
      await fs.promises.access(file)
      let now = new Date()
      await fs.promises.utimes(file, now, now).catch(() => {})
      return file
    } catch (err) {}
    if (!pendingDownloads.has(file)) {
      pendingDownloads.set(file, (async () => {
        let temp = `${file}.${process.pid}.tmp`
        try {
          await fs.promises.mkdir(compilerDir, {recursive: true})
          let response = await this.ctx.curl(compilerBaseURL + encodeURIComponent(entry.path), {
            writeStream: fs.createWriteStream(temp),
            timeout: [10000, 120000],
            followRedirect: true
          })
          if (response.status !== 200) {
            throw new Error(`unexpected response ${response.status}`)
          }
          let {size} = await fs.promises.stat(temp)
          if (size > maxCompilerBytes) {
            throw new Error('compiler binary too large')
          }
          let hash = crypto.createHash('sha256')
          await new Promise((resolve, reject) => {
            let stream = fs.createReadStream(temp)
            stream.on('data', data => hash.update(data))
            stream.on('end', resolve)
            stream.on('error', reject)
          })
          if (hash.digest('hex') !== entry.sha256) {
            throw new Error('compiler binary checksum mismatch')
          }
          await fs.promises.rename(temp, file)
          await this.pruneCompilers(entry.path)
        } catch (err) {
          await fs.promises.unlink(temp).catch(() => {})
          this.ctx.logger.error('downloading compiler %s failed: %s', entry.version, err.message)
          throw new VerificationError(503, 'compiler-unavailable', `Compiler ${entry.version} could not be downloaded`)
        } finally {
          pendingDownloads.delete(file)
        }
      })())
    }
    await pendingDownloads.get(file)
    return file
  }

  // Keep the on-disk cache bounded: drop the least recently used binaries.
  async pruneCompilers(keep) {
    let {compilerDir, maxCachedCompilers} = this.options
    try {
      let files = (await fs.promises.readdir(compilerDir)).filter(name => COMPILER_FILE_PATTERN.test(name) && name !== keep)
      let stats = await Promise.all(files.map(async name => ({name, time: (await fs.promises.stat(path.join(compilerDir, name))).mtimeMs})))
      stats.sort((x, y) => y.time - x.time)
      for (let {name} of stats.slice(Math.max(maxCachedCompilers - 1, 0))) {
        await fs.promises.unlink(path.join(compilerDir, name)).catch(() => {})
      }
    } catch (err) {}
  }

  // Run one compilation in a child process with a hard time limit.
  compile(compilerPath, input) {
    let {compileTimeout, compileMemoryMB, maxConcurrent} = this.options
    if (runningCompilations >= maxConcurrent) {
      throw new VerificationError(503, 'busy', 'Another verification is in progress, please retry in a moment')
    }
    ++runningCompilations
    return new Promise((resolve, reject) => {
      let settled = false
      let timer = null
      let child = fork(path.resolve(__dirname, '..', 'lib', 'solc-worker.js'), [], {
        execArgv: [`--max-old-space-size=${compileMemoryMB}`],
        env: {PATH: process.env.PATH, NODE_ENV: 'production'},
        stdio: ['ignore', 'ignore', 'ignore', 'ipc']
      })
      let finish = (err, result) => {
        if (settled) return
        settled = true
        --runningCompilations
        clearTimeout(timer)
        child.kill('SIGKILL')
        if (err) {
          reject(err)
        } else {
          resolve(result)
        }
      }
      timer = setTimeout(() => {
        finish(new VerificationError(504, 'compile-timeout', `Compilation exceeded the time limit of ${Math.round(compileTimeout / 1000)} seconds`))
      }, compileTimeout)
      child.on('message', message => {
        if (message && typeof message.output === 'string') {
          try {
            finish(null, JSON.parse(message.output))
          } catch (err) {
            finish(new VerificationError(422, 'compilation-failed', 'The compiler returned an unreadable result'))
          }
        } else {
          finish(new VerificationError(422, 'compilation-failed', 'The compiler could not be run', {
            compilerErrors: [String(message && message.error || 'unknown error').slice(0, 2000)]
          }))
        }
      })
      child.on('error', () => finish(new VerificationError(500, 'compiler-crashed', 'The compiler process could not be started')))
      child.on('exit', () => finish(new VerificationError(422, 'compiler-crashed', 'The compiler process ended unexpectedly (out of memory?)')))
      child.send({compilerPath, input})
    })
  }

  // Validate the request body and build the compiler input from it.
  // Nothing of the submitted JSON is passed through unchecked.
  parseRequest(body) {
    let {maxSourceBytes, maxSourceFiles} = this.options
    let fail = message => {
      throw new VerificationError(400, 'invalid-input', message)
    }
    if (!isPlainObject(body)) fail('A JSON object body is required')

    let compiler = typeof body.compiler === 'string' ? body.compiler.trim() : ''
    if (compiler && !compiler.startsWith('v')) compiler = `v${compiler}`
    if (!VERSION_PATTERN.test(compiler)) fail('compiler must be a full version such as v0.8.26+commit.8a97fa7a')

    let contractName = typeof body.contractName === 'string' ? body.contractName.trim() : ''
    let contractFile = null
    let separator = contractName.lastIndexOf(':')
    if (separator >= 0) {
      contractFile = contractName.slice(0, separator)
      contractName = contractName.slice(separator + 1)
      if (!isSafeSourcePath(contractFile)) fail('contractName has an invalid file part')
    }
    if (!/^[A-Za-z_$][A-Za-z0-9_$]{0,127}$/.test(contractName)) fail('contractName is required (letters, digits, _ and $)')

    let license = body.license == null || body.license === '' ? null : String(body.license).trim()
    if (license != null && !/^[A-Za-z0-9 .()+_-]{1,64}$/.test(license)) fail('license must be a short SPDX-style identifier')

    let constructorArguments = body.constructorArguments == null ? '' : String(body.constructorArguments).trim()
    constructorArguments = constructorArguments.replace(/^0x/i, '')
    if (!/^([0-9a-f]{2})*$/i.test(constructorArguments) || constructorArguments.length > 131072) {
      fail('constructorArguments must be hex')
    }

    let sources = {}
    let settings = {}
    let inputType
    let standardJSON = body.standardJson
    let isStandardJSON = standardJSON != null
    if (isStandardJSON) {
      inputType = 'standard-json'
      if (typeof standardJSON === 'string') {
        if (standardJSON.length > maxSourceBytes * 2) fail('standardJson is too large')
        try {
          standardJSON = JSON.parse(standardJSON)
        } catch (err) {
          fail('standardJson is not valid JSON')
        }
      }
      if (!isPlainObject(standardJSON)) fail('standardJson must be a Solidity standard JSON input object')
      if (standardJSON.language !== 'Solidity') fail('standardJson.language must be "Solidity"')
      if (!isPlainObject(standardJSON.sources)) fail('standardJson.sources is required')
      for (let [name, source] of Object.entries(standardJSON.sources)) {
        if (!isSafeSourcePath(name)) fail(`invalid source file name: ${JSON.stringify(String(name).slice(0, 80))}`)
        if (!isPlainObject(source) || typeof source.content !== 'string') {
          fail(`source ${name} must have literal "content" (remote "urls" are not supported)`)
        }
        sources[name] = {content: source.content}
      }
      let given = isPlainObject(standardJSON.settings) ? standardJSON.settings : {}
      if (isPlainObject(given.optimizer)) {
        settings.optimizer = {
          enabled: given.optimizer.enabled === true,
          ...Number.isInteger(given.optimizer.runs) && given.optimizer.runs >= 0 && given.optimizer.runs <= 0xffffffff
            ? {runs: given.optimizer.runs} : {},
          ...isPlainObject(given.optimizer.details) && JSON.stringify(given.optimizer.details).length <= 4096
            ? {details: given.optimizer.details} : {}
        }
      }
      if (given.evmVersion != null) {
        if (!EVM_VERSIONS.includes(given.evmVersion)) fail('unsupported settings.evmVersion')
        settings.evmVersion = given.evmVersion
      }
      if (given.remappings != null) {
        if (!Array.isArray(given.remappings) || given.remappings.length > 200
          || given.remappings.some(item => typeof item !== 'string' || item.length > 512)) {
          fail('settings.remappings must be a list of strings')
        }
        settings.remappings = given.remappings
      }
      if (typeof given.viaIR === 'boolean') settings.viaIR = given.viaIR
      if (isPlainObject(given.metadata)) {
        settings.metadata = {}
        if (['ipfs', 'bzzr1', 'none'].includes(given.metadata.bytecodeHash)) settings.metadata.bytecodeHash = given.metadata.bytecodeHash
        if (typeof given.metadata.useLiteralContent === 'boolean') settings.metadata.useLiteralContent = given.metadata.useLiteralContent
        if (typeof given.metadata.appendCBOR === 'boolean') settings.metadata.appendCBOR = given.metadata.appendCBOR
      }
      if (given.libraries != null) settings.libraries = this.parseLibraries(given.libraries, true, fail)
    } else {
      inputType = 'single-file'
      if (typeof body.source !== 'string' || body.source.trim() === '') fail('source (Solidity code) or standardJson is required')
      let fileName = body.fileName == null || body.fileName === '' ? `${contractName}.sol` : body.fileName
      if (!isSafeSourcePath(fileName)) fail('invalid fileName')
      sources[fileName] = {content: body.source}
      let optimizer = isPlainObject(body.optimizer) ? body.optimizer : {}
      let enabled = [true, 'true', 1, '1'].includes(optimizer.enabled)
      let runs = optimizer.runs == null || optimizer.runs === '' ? 200 : Number(optimizer.runs)
      if (!Number.isInteger(runs) || runs < 0 || runs > 0xffffffff) fail('optimizer.runs must be a non-negative integer')
      settings.optimizer = {enabled, runs}
      if (body.evmVersion != null && body.evmVersion !== '' && body.evmVersion !== 'default') {
        if (!EVM_VERSIONS.includes(body.evmVersion)) fail(`evmVersion must be one of: default, ${EVM_VERSIONS.join(', ')}`)
        settings.evmVersion = body.evmVersion
      }
      if (body.viaIR === true) settings.viaIR = true
      if (body.libraries != null) {
        settings.libraries = {[fileName]: this.parseLibraries(body.libraries, false, fail)}
      }
    }

    let names = Object.keys(sources)
    if (names.length === 0) fail('at least one source file is required')
    if (names.length > maxSourceFiles) fail(`too many source files (limit ${maxSourceFiles})`)
    let totalBytes = names.reduce((sum, name) => sum + name.length + Buffer.byteLength(sources[name].content), 0)
    if (totalBytes > maxSourceBytes) fail(`sources are too large (limit ${maxSourceBytes} bytes)`)
    if (contractFile != null && !(contractFile in sources)) fail('the file named in contractName is not among the sources')

    return {
      compiler, contractName, contractFile, license, constructorArguments, inputType, sources, settings,
      input: {
        language: 'Solidity',
        sources,
        settings: {
          ...settings,
          outputSelection: {[contractFile == null ? '*' : contractFile]: {[contractName]: OUTPUT_SELECTION}}
        }
      }
    }
  }

  parseLibraries(value, nested, fail) {
    let parseMap = map => {
      if (!isPlainObject(map) || Object.keys(map).length > 100) fail('libraries must map library names to addresses')
      let result = {}
      for (let [name, address] of Object.entries(map)) {
        address = String(address).toLowerCase()
        address = address.replace(/^0x/, '')
        if (!/^[A-Za-z_$][A-Za-z0-9_$]{0,127}$/.test(name) || !/^[0-9a-f]{40}$/.test(address)) {
          fail('libraries must map library names to 20-byte hex addresses')
        }
        result[name] = `0x${address}`
      }
      return result
    }
    if (!nested) {
      return parseMap(value)
    }
    if (!isPlainObject(value) || Object.keys(value).length > 100) fail('settings.libraries must be an object')
    let result = {}
    for (let [file, map] of Object.entries(value)) {
      if (file !== '' && !isSafeSourcePath(file)) fail('invalid file name in settings.libraries')
      result[file] = parseMap(map)
    }
    return result
  }

  // The transaction that deployed a contract and its payload (creation code
  // + constructor arguments). Null for contracts created by other contracts
  // or present since genesis.
  async getContractCreation(contractAddress) {
    const {Address, OutputScript} = this.app.qtuminfo.lib
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let [receipt] = await db.query(sql`
      SELECT
        receipt.block_height AS blockHeight, receipt.sender_type AS senderType, receipt.sender_data AS senderData,
        receipt.output_index AS outputIndex, receipt.excepted AS excepted,
        tx.id AS transactionId, header.timestamp AS timestamp, output.scriptpubkey AS scriptPubKey
      FROM (
        SELECT _id FROM evm_receipt WHERE contract_address = ${contractAddress} ORDER BY _id ASC LIMIT 1
      ) first
      INNER JOIN evm_receipt receipt ON receipt._id = first._id
      INNER JOIN transaction tx ON tx._id = receipt.transaction_id
      INNER JOIN transaction_output output ON output.transaction_id = receipt.transaction_id AND output.output_index = receipt.output_index
      LEFT JOIN header ON header.height = receipt.block_height
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    if (!receipt) {
      return null
    }
    let script = OutputScript.fromBuffer(receipt.scriptPubKey)
    if (![OutputScript.EVM_CONTRACT_CREATE, OutputScript.EVM_CONTRACT_CREATE_SENDER].includes(script.type)) {
      return null
    }
    return {
      transactionId: receipt.transactionId,
      outputIndex: receipt.outputIndex,
      blockHeight: receipt.blockHeight === 0xffffffff ? null : receipt.blockHeight,
      timestamp: receipt.timestamp,
      creator: new Address({
        type: this.ctx.model.Address.getType(receipt.senderType),
        data: receipt.senderData,
        chain: this.app.chain
      }).toString(),
      excepted: receipt.excepted,
      byteCode: script.byteCode
    }
  }

  async getOnchainCode(contractAddress) {
    const {Contract} = this.ctx.model
    let contract = await Contract.findOne({
      where: {address: contractAddress},
      attributes: ['bytecodeSha256sum'],
      transaction: this.ctx.state.transaction
    })
    let code = contract && await this.ctx.service.contract.getContractBytecode(contract.bytecodeSha256sum)
    if (!code) {
      // not indexed with code: ask the node
      try {
        let client = new this.app.qtuminfo.rpc(this.app.config.qtuminfo.rpc)
        let info = await client.getaccountinfo(contractAddress.toString('hex'))
        code = info && info.code
      } catch (err) {}
    }
    return code || null
  }

  async verify(contract, body) {
    const db = this.ctx.model
    const {VerifiedContract, VerifiedContractSource} = db
    if (contract.vm !== 'evm') {
      throw new VerificationError(400, 'invalid-input', 'Only EVM contracts can be verified')
    }
    let request = this.parseRequest(body)
    let existing = await VerifiedContract.findOne({
      where: {contractAddress: contract.contractAddress},
      attributes: ['matchType']
    })
    if (existing && existing.matchType === 'exact') {
      throw new VerificationError(409, 'already-verified', 'This contract is already verified with an exact match')
    }
    let entry = (await this.getCompilerList()).find(item => item.version === request.compiler)
    if (!entry) {
      throw new VerificationError(400, 'invalid-compiler', 'Unsupported compiler version, see /compilers')
    }
    let onchainCode = await this.getOnchainCode(contract.contractAddress)
    if (!onchainCode) {
      throw new VerificationError(422, 'no-bytecode', 'The contract has no code on chain (self-destructed?)')
    }

    let compilerPath = await this.ensureCompiler(entry)
    let output = await this.compile(compilerPath, request.input)
    let messages = Array.isArray(output.errors) ? output.errors : []
    let errors = messages.filter(item => item.severity === 'error')
    let format = list => list.slice(0, 20).map(item => String(item.formattedMessage || item.message || '').slice(0, 2000))
    if (errors.length) {
      throw new VerificationError(422, 'compilation-failed', 'Compilation failed', {compilerErrors: format(errors)})
    }

    let candidates = []
    let available = []
    for (let [file, contracts] of Object.entries(output.contracts || {})) {
      for (let [name, artifact] of Object.entries(contracts)) {
        available.push(`${file}:${name}`)
        if (name === request.contractName && (request.contractFile == null || request.contractFile === file)) {
          candidates.push({file, artifact})
        }
      }
    }
    if (candidates.length === 0) {
      throw new VerificationError(422, 'contract-not-found', `Contract ${request.contractName} was not found in the compiled sources`, {
        compilerErrors: format(messages)
      })
    }

    let creation = await this.getContractCreation(contract.contractAddress)
    let result = null
    for (let {file, artifact} of candidates) {
      let evm = artifact.evm || {}
      let deployed = evm.deployedBytecode || {}
      let match
      try {
        match = bytecode.compareRuntime({
          onchain: onchainCode,
          compiled: deployed.object,
          immutableReferences: deployed.immutableReferences,
          linkReferences: deployed.linkReferences
        })
      } catch (err) {
        match = null
      }
      if (match && (!result || match === 'exact' && result.match !== 'exact')) {
        result = {file, artifact, match}
      }
    }
    if (!result) {
      let onchainCompiler = bytecode.extractCompilerVersion(onchainCode)
      let compiled = (candidates[0].artifact.evm || {}).deployedBytecode || {}
      throw new VerificationError(422, 'bytecode-mismatch', 'The compiled bytecode does not match the code on chain', {
        ...onchainCompiler ? {onchainCompilerVersion: onchainCompiler} : {},
        onchainBytecodeLength: onchainCode.length / 2,
        compiledBytecodeLength: String(compiled.object || '').length / 2,
        hint: (compiled.object || '').length === 0
          ? 'The contract compiled to no code: it is abstract or an interface'
          : 'Check the compiler version, optimizer settings (enabled, runs), EVM version and that the exact deployed sources are submitted'
      })
    }

    let creationMatch = null
    let constructorArguments = request.constructorArguments.toLowerCase()
    let warnings = []
    if (creation) {
      let compared = {match: null}
      try {
        compared = bytecode.compareCreation({
          onchain: creation.byteCode.toString('hex'),
          compiled: (result.artifact.evm.bytecode || {}).object,
          linkReferences: (result.artifact.evm.bytecode || {}).linkReferences
        })
      } catch (err) {}
      if (compared.match) {
        creationMatch = compared.match
        if (constructorArguments && constructorArguments !== compared.constructorArguments) {
          warnings.push('The submitted constructor arguments differ from the deployment transaction; the on-chain values were stored')
        }
        constructorArguments = compared.constructorArguments
      }
    }

    let abi = Array.isArray(result.artifact.abi) ? result.artifact.abi : []
    let transaction = await db.transaction()
    let verifiedAt = Math.floor(Date.now() / 1000)
    try {
      await VerifiedContractSource.destroy({where: {contractAddress: contract.contractAddress}, transaction})
      await VerifiedContract.destroy({where: {contractAddress: contract.contractAddress}, transaction})
      await VerifiedContract.create({
        contractAddress: contract.contractAddress,
        name: request.contractName,
        fileName: result.file,
        language: 'Solidity',
        inputType: request.inputType,
        compilerVersion: request.compiler,
        optimizationEnabled: Boolean(request.settings.optimizer && request.settings.optimizer.enabled),
        optimizationRuns: request.settings.optimizer && request.settings.optimizer.runs != null ? request.settings.optimizer.runs : 200,
        evmVersion: request.settings.evmVersion || null,
        license: request.license,
        matchType: result.match,
        creationMatch,
        constructorArguments: constructorArguments ? Buffer.from(constructorArguments, 'hex') : null,
        abi: JSON.stringify(abi),
        settings: JSON.stringify(request.settings),
        verifiedAt
      }, {transaction})
      await VerifiedContractSource.bulkCreate(
        Object.entries(request.sources).map(([name, {content}], index) => ({
          contractAddress: contract.contractAddress,
          fileIndex: index,
          path: name,
          content
        })),
        {validate: false, transaction, logging: false}
      )
      await transaction.commit()
    } catch (err) {
      await transaction.rollback()
      throw err
    }
    return {match: result.match, warnings}
  }

  // Verified source of a contract, or null
  async getVerification(contractAddress, {withSources = true} = {}) {
    const {VerifiedContract, VerifiedContractSource} = this.ctx.model
    let row = await VerifiedContract.findOne({where: {contractAddress}})
    if (!row) {
      return null
    }
    let sources = []
    if (withSources) {
      sources = await VerifiedContractSource.findAll({
        where: {contractAddress},
        attributes: ['path', 'content'],
        order: [['fileIndex', 'ASC']]
      })
    }
    let abi = JSON.parse(row.abi)
    let constructorArguments = row.constructorArguments ? row.constructorArguments : null
    return {
      name: row.name,
      fileName: row.fileName,
      language: row.language,
      inputType: row.inputType,
      compiler: row.compilerVersion,
      optimization: {enabled: Boolean(row.optimizationEnabled), runs: row.optimizationRuns},
      evmVersion: row.evmVersion || 'default',
      license: row.license,
      matchType: row.matchType,
      creationMatch: row.creationMatch,
      constructorArguments: constructorArguments && constructorArguments.toString('hex'),
      decodedConstructorArguments: constructorArguments && abiLib.decodeConstructor(abiLib.createInterface(abi), constructorArguments),
      abi,
      settings: JSON.parse(row.settings),
      sources: sources.map(source => ({path: source.path, content: source.content})),
      verifiedAt: row.verifiedAt
    }
  }

  // The best ABI known for a contract: verified source, else the standard
  // token interface of its detected type. `type` is the indexer's type.
  async getABI(contractAddress, type) {
    const {VerifiedContract} = this.ctx.model
    let row = await VerifiedContract.findOne({where: {contractAddress}, attributes: ['name', 'abi']})
    if (row) {
      return {source: 'verified', name: row.name, abi: JSON.parse(row.abi)}
    }
    if (type === 'qrc20') {
      return {source: 'drc20', name: null, abi: abiLib.standardABIs.drc20}
    } else if (type === 'qrc721') {
      return {source: 'drc721', name: null, abi: abiLib.standardABIs.drc721}
    }
    return {source: null, name: null, abi: null}
  }

  // Another verified contract with identical runtime code, if any
  async getSimilarVerifiedContract(contractAddress) {
    const db = this.ctx.model
    const {sql} = this.ctx.helper
    let [row] = await db.query(sql`
      SELECT verified_contract.contract_address AS address, verified_contract.name AS name
      FROM contract
      INNER JOIN contract other ON other.bytecode_sha256sum = contract.bytecode_sha256sum AND other.address != contract.address
      INNER JOIN verified_contract ON verified_contract.contract_address = other.address
      WHERE contract.address = ${contractAddress}
      LIMIT 1
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    return row ? {address: row.address.toString('hex'), name: row.name} : null
  }

  async listVerifiedContracts() {
    const db = this.ctx.model
    const {VerifiedContract} = db
    const {sql} = this.ctx.helper
    let {limit, offset} = this.ctx.state.pagination
    let totalCount = await VerifiedContract.count()
    // transaction counts stop at this many index entries per contract
    const countLimit = 100000
    let list = await db.query(sql`
      SELECT
        list.contract_address AS address, list.name AS name, list.compiler_version AS compiler,
        list.optimization_enabled AS optimizationEnabled, list.optimization_runs AS optimizationRuns,
        list.evm_version AS evmVersion, list.license AS license, list.match_type AS matchType,
        list.verified_at AS verifiedAt, contract.type AS type
      FROM (
        SELECT contract_address, name, compiler_version, optimization_enabled, optimization_runs,
          evm_version, license, match_type, verified_at
        FROM verified_contract
        ORDER BY verified_at DESC, contract_address ASC
        LIMIT ${offset}, ${limit}
      ) list
      LEFT JOIN contract ON contract.address = list.contract_address
      ORDER BY list.verified_at DESC, list.contract_address ASC
    `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
    // capped per contract (index range on evm_receipt.contract)
    for (let item of list) {
      let [{count}] = await db.query(sql`
        SELECT COUNT(*) AS count FROM (
          SELECT 1 FROM evm_receipt WHERE contract_address = ${item.address} LIMIT ${countLimit}
        ) receipts
      `, {type: db.QueryTypes.SELECT, transaction: this.ctx.state.transaction})
      item.transactionCount = count
    }
    return {
      totalCount,
      contracts: list.map(item => ({
        address: item.address.toString('hex'),
        name: item.name,
        type: {qrc20: 'drc20', qrc721: 'drc721'}[item.type] || item.type || null,
        compiler: item.compiler,
        optimization: {enabled: Boolean(item.optimizationEnabled), runs: item.optimizationRuns},
        evmVersion: item.evmVersion || 'default',
        license: item.license,
        matchType: item.matchType,
        verifiedAt: item.verifiedAt,
        transactionCount: Number(item.transactionCount),
        transactionCountCapped: Number(item.transactionCount) >= countLimit
      }))
    }
  }
}

VerificationService.VerificationError = VerificationError

module.exports = VerificationService
