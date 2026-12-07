// Pure helpers to compare compiler output with on-chain bytecode.

// Unlinked library placeholders (`__$<34 hex>$__` or the legacy
// `__LibraryName_____`) are not hex; replace them by zero bytes.
function hexToBuffer(hex) {
  hex = String(hex || '').replace(/^0x/, '')
    .replace(/__.{36}__/g, '0'.repeat(40))
  if (!/^([0-9a-f]{2})*$/i.test(hex)) {
    throw new Error('invalid bytecode hex')
  }
  return Buffer.from(hex, 'hex')
}

// Solidity appends CBOR-encoded metadata (ipfs/swarm hash of the metadata
// file, compiler version) followed by its 2-byte big-endian length. The hash
// changes with comments, file names and paths, so it is compared separately.
function splitMetadata(code) {
  if (code.length >= 4) {
    let length = code.readUInt16BE(code.length - 2)
    let start = code.length - 2 - length
    // A CBOR map with 1..5 entries starts with 0xa1..0xa5
    if (length > 0 && start >= 0 && code[start] >= 0xa1 && code[start] <= 0xa5) {
      return {code: code.slice(0, start), metadata: code.slice(start)}
    }
  }
  return {code, metadata: Buffer.alloc(0)}
}

function collectRanges(immutableReferences = {}, linkReferences = {}) {
  let ranges = []
  for (let list of Object.values(immutableReferences || {})) {
    for (let {start, length} of list) ranges.push({start, length})
  }
  for (let file of Object.values(linkReferences || {})) {
    for (let list of Object.values(file)) {
      for (let {start, length} of list) ranges.push({start, length})
    }
  }
  return ranges
}

function mask(buffer, ranges) {
  let result = Buffer.from(buffer)
  for (let {start, length} of ranges) {
    if (Number.isInteger(start) && Number.isInteger(length) && start >= 0 && start < result.length) {
      result.fill(0, start, Math.min(start + length, result.length))
    }
  }
  return result
}

// Compare the deployed (runtime) code. Immutable values and linked library
// addresses only exist on chain, so those byte ranges are ignored.
// Returns 'exact' (identical including metadata), 'partial' (only the
// metadata section differs) or null.
function compareRuntime({onchain, compiled, immutableReferences, linkReferences}) {
  let onchainCode = hexToBuffer(onchain)
  let compiledCode = hexToBuffer(compiled)
  if (onchainCode.length === 0 || compiledCode.length === 0) {
    return null
  }
  let ranges = collectRanges(immutableReferences, linkReferences)
  let a = mask(onchainCode, ranges)
  let b = mask(compiledCode, ranges)
  if (a.equals(b)) {
    return 'exact'
  }
  let left = splitMetadata(a)
  let right = splitMetadata(b)
  if (left.code.length > 0 && left.code.equals(right.code)) {
    return 'partial'
  }
  return null
}

// Compare the creation transaction payload (creation code followed by the
// ABI-encoded constructor arguments) with the compiled creation code.
// Returns {match, constructorArguments} where match is 'exact', 'partial'
// or null; constructorArguments is the trailing data (hex) when matched.
function compareCreation({onchain, compiled, linkReferences}) {
  let onchainCode = hexToBuffer(onchain)
  let compiledCode = hexToBuffer(compiled)
  if (compiledCode.length === 0 || onchainCode.length < compiledCode.length) {
    return {match: null, constructorArguments: null}
  }
  let ranges = collectRanges({}, linkReferences)
  let prefix = mask(onchainCode.slice(0, compiledCode.length), ranges)
  let expected = mask(compiledCode, ranges)
  let constructorArguments = onchainCode.slice(compiledCode.length).toString('hex')
  if (prefix.equals(expected)) {
    return {match: 'exact', constructorArguments}
  }
  // The creation code ends with the runtime code and its metadata
  let left = splitMetadata(prefix)
  let right = splitMetadata(expected)
  if (left.code.length > 0 && left.metadata.length === right.metadata.length && left.code.equals(right.code)) {
    return {match: 'partial', constructorArguments}
  }
  return {match: null, constructorArguments: null}
}

// Decode the well-known keys of the metadata CBOR map without a CBOR
// library: only the compiler version is needed, as a hint for the user.
function extractCompilerVersion(code) {
  let {metadata} = splitMetadata(hexToBuffer(code))
  let marker = Buffer.from('64736f6c6343', 'hex') // "dsolc" + 3-byte string header
  let index = metadata.indexOf(marker)
  if (index < 0 || index + marker.length + 3 > metadata.length) {
    return null
  }
  let version = metadata.slice(index + marker.length, index + marker.length + 3)
  return `${version[0]}.${version[1]}.${version[2]}`
}

Object.assign(exports, {hexToBuffer, splitMetadata, compareRuntime, compareCreation, extractCompilerVersion})
