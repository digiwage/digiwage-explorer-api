// ABI helpers: standard token ABIs, a built-in selector table and
// JSON-friendly decoding of call data and event logs.
const {Interface} = require('@ethersproject/abi')

const WRC20_FRAGMENTS = [
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function decimals() view returns (uint8)',
  'function totalSupply() view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function transfer(address to, uint256 value) returns (bool)',
  'function transferFrom(address from, address to, uint256 value) returns (bool)',
  'function approve(address spender, uint256 value) returns (bool)',
  'event Transfer(address indexed from, address indexed to, uint256 value)',
  'event Approval(address indexed owner, address indexed spender, uint256 value)'
]

const WRC721_FRAGMENTS = [
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function tokenURI(uint256 tokenId) view returns (string)',
  'function totalSupply() view returns (uint256)',
  'function tokenByIndex(uint256 index) view returns (uint256)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function getApproved(uint256 tokenId) view returns (address)',
  'function isApprovedForAll(address owner, address operator) view returns (bool)',
  'function supportsInterface(bytes4 interfaceId) view returns (bool)',
  'function approve(address to, uint256 tokenId)',
  'function setApprovalForAll(address operator, bool approved)',
  'function transferFrom(address from, address to, uint256 tokenId)',
  'function safeTransferFrom(address from, address to, uint256 tokenId)',
  'function safeTransferFrom(address from, address to, uint256 tokenId, bytes data)',
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)',
  'event Approval(address indexed owner, address indexed approved, uint256 indexed tokenId)',
  'event ApprovalForAll(address indexed owner, address indexed operator, bool approved)'
]

// Common methods/events of widely used contract patterns, to name calls to
// contracts whose source is not verified. First match wins for a selector.
const COMMON_FRAGMENTS = [
  ...WRC20_FRAGMENTS,
  ...WRC721_FRAGMENTS,
  // token extensions
  'function increaseAllowance(address spender, uint256 addedValue) returns (bool)',
  'function decreaseAllowance(address spender, uint256 subtractedValue) returns (bool)',
  'function mint(address to, uint256 amount)',
  'function mint(uint256 amount)',
  'function safeMint(address to, uint256 tokenId)',
  'function safeMint(address to)',
  'function safeMint(address to, string uri)',
  'function burn(uint256 amount)',
  'function burn(address from, uint256 amount)',
  'function burnFrom(address account, uint256 amount)',
  'function cap() view returns (uint256)',
  'function version() view returns (string)',
  'function baseURI() view returns (string)',
  'function setBaseURI(string baseURI)',
  'function permit(address owner, address spender, uint256 value, uint256 deadline, uint8 v, bytes32 r, bytes32 s)',
  'function nonces(address owner) view returns (uint256)',
  'function DOMAIN_SEPARATOR() view returns (bytes32)',
  // wrapped coin
  'function deposit() payable',
  'function withdraw(uint256 amount)',
  'function withdraw()',
  // ownable
  'function owner() view returns (address)',
  'function transferOwnership(address newOwner)',
  'function renounceOwnership()',
  'function acceptOwnership()',
  'function pendingOwner() view returns (address)',
  // pausable
  'function pause()',
  'function unpause()',
  'function paused() view returns (bool)',
  // access control
  'function hasRole(bytes32 role, address account) view returns (bool)',
  'function getRoleAdmin(bytes32 role) view returns (bytes32)',
  'function grantRole(bytes32 role, address account)',
  'function revokeRole(bytes32 role, address account)',
  'function renounceRole(bytes32 role, address account)',
  // proxies
  'function implementation() view returns (address)',
  'function upgradeTo(address newImplementation)',
  'function upgradeToAndCall(address newImplementation, bytes data) payable',
  'function initialize()',
  // batching
  'function multicall(bytes[] data) returns (bytes[] results)',
  // multi-token
  'function balanceOfBatch(address[] accounts, uint256[] ids) view returns (uint256[])',
  'function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)',
  'function safeBatchTransferFrom(address from, address to, uint256[] ids, uint256[] amounts, bytes data)',
  'function uri(uint256 id) view returns (string)',
  // events
  'event OwnershipTransferred(address indexed previousOwner, address indexed newOwner)',
  'event OwnershipTransferStarted(address indexed previousOwner, address indexed newOwner)',
  'event Paused(address account)',
  'event Unpaused(address account)',
  'event RoleGranted(bytes32 indexed role, address indexed account, address indexed sender)',
  'event RoleRevoked(bytes32 indexed role, address indexed account, address indexed sender)',
  'event RoleAdminChanged(bytes32 indexed role, bytes32 indexed previousAdminRole, bytes32 indexed newAdminRole)',
  'event Deposit(address indexed dst, uint256 wad)',
  'event Withdrawal(address indexed src, uint256 wad)',
  'event Upgraded(address indexed implementation)',
  'event Initialized(uint8 version)',
  'event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)',
  'event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)',
  'event URI(string value, uint256 indexed id)'
]

function toJSON(fragments) {
  return JSON.parse(new Interface(fragments).format('json'))
}

const standardABIs = {
  drc20: toJSON(WRC20_FRAGMENTS),
  drc721: toJSON(WRC721_FRAGMENTS)
}

function describeInputs(inputs) {
  return inputs.map(input => ({
    name: input.name || '',
    type: input.type,
    ...input.indexed == null ? {} : {indexed: Boolean(input.indexed)}
  }))
}

// selector (8 hex) -> method description; topic (64 hex) -> list of event
// descriptions (the same topic can carry different indexed layouts, e.g.
// the WRC20 and WRC721 Transfer events).
const methodTable = new Map()
const eventTable = new Map()
for (let text of COMMON_FRAGMENTS) {
  let iface = new Interface([text])
  let fragment = iface.fragments[0]
  if (fragment.type === 'function') {
    let selector = iface.getSighash(fragment).slice(2)
    if (!methodTable.has(selector)) {
      methodTable.set(selector, {
        selector,
        name: fragment.name,
        signature: fragment.format(),
        inputs: describeInputs(fragment.inputs),
        interface: iface
      })
    }
  } else if (fragment.type === 'event') {
    let topic = iface.getEventTopic(fragment).slice(2)
    let list = eventTable.get(topic) || []
    let indexed = fragment.inputs.filter(input => input.indexed).length
    if (!list.some(item => item.indexed === indexed)) {
      list.push({topic, name: fragment.name, signature: fragment.format(), indexed, interface: iface})
    }
    eventTable.set(topic, list)
  }
}

function lookupMethod(selector) {
  let item = methodTable.get(String(selector).toLowerCase()
    .replace(/^0x/, ''))
  if (!item) {
    return null
  }
  let {selector: id, name, signature, inputs} = item
  return {selector: id, name, signature, inputs}
}

function lookupEvents(topic) {
  let list = eventTable.get(String(topic).toLowerCase()
    .replace(/^0x/, '')) || []
  return list.map(({topic: id, name, signature, interface: iface}) => ({
    topic: id,
    name,
    signature,
    inputs: describeInputs(iface.fragments[0].inputs)
  }))
}

function listMethods() {
  return [...methodTable.values()].map(({selector, name, signature, inputs}) => ({selector, name, signature, inputs}))
}

function createInterface(abi) {
  try {
    return new Interface(abi)
  } catch (err) {
    return null
  }
}

function formatValue(type, value) {
  if (type.baseType === 'array') {
    return [...value].map(item => formatValue(type.arrayChildren, item))
  } else if (type.baseType === 'tuple') {
    return type.components.map((component, index) => ({
      name: component.name || '',
      type: component.type,
      value: formatValue(component, value[index])
    }))
  } else if (type.baseType === 'address') {
    return String(value).slice(2)
      .toLowerCase()
  } else if (type.baseType === 'bool') {
    return Boolean(value)
  } else if (/^u?int/.test(type.baseType)) {
    return value.toString()
  } else if (value && value._isIndexed) {
    // indexed dynamic value: only its hash is in the log
    return value.hash
  }
  return value
}

function formatParams(inputs, values) {
  return inputs.map((input, index) => ({
    name: input.name || '',
    type: input.type,
    ...input.indexed == null ? {} : {indexed: Boolean(input.indexed)},
    value: formatValue(input, values[index])
  }))
}

// data: Buffer of call data (selector + arguments)
function decodeCall(iface, data) {
  if (!iface || data.length < 4) {
    return null
  }
  try {
    let fragment = iface.getFunction(`0x${data.slice(0, 4).toString('hex')}`)
    let values = iface._abiCoder.decode(fragment.inputs, data.slice(4))
    return {
      name: fragment.name,
      signature: fragment.format(),
      params: formatParams(fragment.inputs, values)
    }
  } catch (err) {
    return null
  }
}

function decodeCallWithTable(data) {
  if (data.length < 4) {
    return null
  }
  let item = methodTable.get(data.slice(0, 4).toString('hex'))
  if (!item) {
    return null
  }
  return decodeCall(item.interface, data) || {name: item.name, signature: item.signature, params: null}
}

function decodeConstructor(iface, data) {
  if (!iface || !iface.deploy || iface.deploy.inputs.length === 0) {
    return null
  }
  try {
    let values = iface._abiCoder.decode(iface.deploy.inputs, data)
    return formatParams(iface.deploy.inputs, values)
  } catch (err) {
    return null
  }
}

// topics: array of Buffers, data: Buffer
function decodeLog(iface, topics, data) {
  if (!iface || topics.length === 0) {
    return null
  }
  try {
    let log = iface.parseLog({
      topics: topics.map(topic => `0x${topic.toString('hex')}`),
      data: `0x${data.toString('hex')}`
    })
    return {
      name: log.name,
      signature: log.signature,
      params: formatParams(log.eventFragment.inputs, log.args)
    }
  } catch (err) {
    return null
  }
}

function decodeLogWithTable(topics, data) {
  if (topics.length === 0) {
    return null
  }
  let list = eventTable.get(topics[0].toString('hex'))
  if (!list) {
    return null
  }
  let item = list.find(entry => entry.indexed === topics.length - 1)
  return item ? decodeLog(item.interface, topics, data) : null
}

Object.assign(exports, {
  standardABIs,
  lookupMethod, lookupEvents, listMethods,
  createInterface,
  decodeCall, decodeCallWithTable, decodeConstructor,
  decodeLog, decodeLogWithTable
})
