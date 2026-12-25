# Explorer endpoints

Endpoints added for the explorer's detail pages, charts and tools. Amounts are
strings in the smallest unit (WAGE: 8 decimals; tokens: their `decimals`).
Contract and token addresses are 40-hex without `0x`. Paginated endpoints
accept the [pagination parameters](../README.md#pagination-parameters) and
return `totalCount`.

* [Contract verification](#contract-verification)
* [Decoding](#decoding)
* [Pending transactions](#pending-transactions)
* [Search](#search)
* [Statistics](#statistics)
* [WRC20 and WRC721 tokens](#wrc20-and-wrc721-tokens)
* [Address additions and CSV export](#address-additions-and-csv-export)
* [Indexer extras](#indexer-extras): internal transactions, decoded token
  transfers, block economics, forked blocks, contract creators
* [Configuration](#configuration)

## Contract verification

Sources are compiled with the official Solidity compiler (solc-js, downloaded
on first use from `binaries.soliditylang.org`, checksum-checked and cached on
disk) in a separate process with time and memory limits. The compiled runtime
bytecode is compared with the code on chain:

* `exact`: identical, including the metadata hash.
* `partial`: identical except for the trailing CBOR metadata (comments, file
  names or paths differ).

Immutable variables and linked library addresses are ignored in the
comparison. When the deployment transaction is known, the creation code is
compared too (`creationMatch`) and the constructor arguments are taken from
it. Sources must be complete: imports are resolved only among the submitted
files (no file system, no URLs). A contract verified with an `exact` match
cannot be verified again; a `partial` match can be upgraded.

### `POST /contract/:contract/verify`

Rate limited per IP (`verification.ratelimit`, default 10 per 10 minutes);
one compilation at a time per worker (`503 busy` otherwise).

JSON body, single file:

```json
{
  "compiler": "v0.8.24+commit.e11b9ed9",
  "contractName": "MyToken",
  "fileName": "MyToken.sol",
  "source": "// SPDX-License-Identifier: MIT\npragma solidity ^0.8.0; ...",
  "optimizer": {"enabled": true, "runs": 200},
  "evmVersion": "default",
  "viaIR": false,
  "libraries": {"SafeMath": "1234...40hex"},
  "constructorArguments": "000000...",
  "license": "MIT"
}
```

Standard JSON input: give `standardJson` (object or string) instead of
`source`/`optimizer`/`evmVersion`; `contractName` may be `path/File.sol:Name`.
Only `language`, `sources[*].content` and `settings.optimizer`, `evmVersion`,
`remappings`, `viaIR`, `metadata`, `libraries` are used.

Response `200`:

```json
{"status": "verified", "address": "40hex", "matchType": "exact", "warnings": []}
```

Errors (`400`, `409`, `422`, `503`, `504`):
`{"status": "error", "code": "...", "message": "...", ...details}` with codes
`invalid-input`, `invalid-compiler`, `already-verified`, `no-bytecode`,
`compilation-failed` (`compilerErrors: [string]`), `contract-not-found`,
`bytecode-mismatch` (`onchainCompilerVersion`, `onchainBytecodeLength`,
`compiledBytecodeLength`, `hint`), `compile-timeout`, `compiler-crashed`,
`compiler-unavailable`, `compiler-list-unavailable`, `busy`.

### `GET /contract/:contract/source`

Verified:

```json
{
  "address": "40hex", "verified": true,
  "name": "MyToken", "fileName": "MyToken.sol", "language": "Solidity",
  "inputType": "single-file", "compiler": "v0.8.24+commit.e11b9ed9",
  "optimization": {"enabled": true, "runs": 200}, "evmVersion": "default",
  "license": "MIT", "matchType": "exact", "creationMatch": "exact",
  "constructorArguments": "hex or null",
  "decodedConstructorArguments": [{"name": "v", "type": "uint256", "value": "42"}],
  "abi": [], "settings": {}, "sources": [{"path": "MyToken.sol", "content": "..."}],
  "verifiedAt": 1796600000
}
```

Not verified: `{"address", "verified": false, "similar": {"address", "name"} | null, "onchainCompilerVersion": "0.8.24" | null}`
(`similar`: another verified contract with identical code).

### `GET /contract/:contract/abi`

`{"address", "source": "verified" | "wrc20" | "wrc721" | null, "name", "abi": [] | null}`:
the verified ABI, else the standard token ABI for detected tokens.

### `GET /contracts/verified`

Paginated (max 100), newest first:
`{"totalCount", "contracts": [{"address", "name", "type", "compiler", "optimization", "evmVersion", "license", "matchType", "verifiedAt", "transactionCount", "transactionCountCapped"}]}`
(`transactionCount` stops at 100000).

### `GET /compilers`

`{"compilers": ["v0.8.30+commit.73712a01", ...], "evmVersions": ["homestead", ...], "limits": {"maxSourceBytes", "maxSourceFiles"}}`.
Releases from 0.4.11, newest first; the list is cached for 6 hours.

## Decoding

### `GET /tx/:id/decoded`

Every contract call/create output of the transaction, with the method and the
receipt's event logs decoded with the best ABI known: the verified ABI, else the
standard WRC20/WRC721 ABI, else the built-in table of common methods/events.

```json
{
  "id": "64hex", "blockHeight": 5686,
  "calls": [{
    "outputIndex": 0, "type": "call", "contractAddress": "40hex",
    "contractName": null, "contractType": "wrc721",
    "token": {"name": "...", "symbol": "..."},
    "value": "0", "gasLimit": 250000, "gasPrice": 40,
    "input": "hex", "selector": "23b872dd",
    "abiSource": "verified" | "wrc20" | "wrc721" | "builtin" | null,
    "method": {"name": "transferFrom", "signature": "transferFrom(address,address,uint256)",
               "params": [{"name": "from", "type": "address", "value": "40hex"}]},
    "receipt": {"sender": "address", "gasUsed": 31990, "excepted": "None", "exceptedMessage": ""},
    "logs": [{"logIndex": 0, "address": "40hex", "contractName", "contractType", "token",
              "topics": ["64hex"], "data": "hex", "abiSource": "wrc721",
              "event": {"name": "Transfer", "signature": "...", "params": [{"name", "type", "indexed", "value"}]}}]
  }]
}
```

Values: addresses as 40-hex, integers as decimal strings, `bool` as boolean,
bytes as `0x` hex, tuples as `[{name, type, value}]`, arrays as arrays.
`method`/`event` is `null` when nothing matched; `method.params` is `null`
when only the selector is known.

### `GET /misc/method/:selector`

`selector`: 8 hex. `{"selector", "name", "signature", "inputs": [{"name", "type"}]}` or `404`.

### `GET /misc/event/:topic`

`topic`: 64 hex. `[{"topic", "name", "signature", "inputs": [{"name", "type", "indexed"}]}]` or `404`
(the same topic may have several indexed layouts, e.g. WRC20/WRC721 `Transfer`).

## Pending transactions

### `GET /txs/pending`

Paginated (default 50, max 100), newest first by first-seen time. Listed from
the indexer's `mempool_transaction` table when it exists (first seen by the
indexer), otherwise from the node's `getrawmempool`. Cached for 5 seconds.

```json
{
  "totalCount": 3,
  "transactions": [{
    "id": "64hex", "firstSeen": 1796600000, "type": "transfer" | "contract_call" | "contract_create",
    "size": 225, "weight": 900, "fee": "22600", "feeRate": 100.444,
    "from": ["address"], "fromCount": 1,
    "to": [{"address": "address", "value": "100000000"}], "toCount": 2,
    "value": "outputValue", "inputValue": "..."
  }]
}
```

`feeRate` is satoshi per virtual byte; `from`/`to` list at most 5 entries.

## Search

### `GET /search?q=<text>&limit=10`

Typed results for search suggestions (`limit` 1..25):

```json
{"query": "BVV", "results": [
  {"type": "block", "height": 1000, "hash": "64hex", "timestamp": 1796262735},
  {"type": "transaction", "id": "64hex", "blockHeight": 12543},
  {"type": "address", "address": "tU31..."},
  {"type": "contract", "address": "40hex", "contractType": "wrc721", "name": "...", "symbol": "...", "verified": false},
  {"type": "token", "tokenType": "wrc20", "address": "40hex", "name": "...", "symbol": "BVV5", "decimals": 8, "holders": 1}
]}
```

A height, block hash, transaction id, address or contract address is looked
up by key. Other text matches token name/symbol prefixes (exact symbol first,
then by holders) from an in-memory token directory refreshed every 5 minutes,
and verified contract name prefixes (indexed). `GET /search?query=` keeps its
old single-result response (`{"type": ...}`).

## Statistics

### `GET /stats/summary`

Cached for 30 seconds.

```json
{
  "height": 12544, "timestamp": 1796618810,
  "transactions": 24910, "contractTransactions": 17, "addresses": 209,
  "contracts": 10, "wrc20Tokens": 3, "wrc721Tokens": 1, "verifiedContracts": 0,
  "averageBlockTime": 32.7, "averageBlockTimeBlocks": 100,
  "blocks24h": 2800, "transactions24h": 5600,
  "latestReward": {"height": 12544, "reward": "6000000000", "subsidy": "6000000000", "fees": "0"}
}
```

`transactions` counts every transaction including coinbase and coinstake;
`addresses` counts non-contract addresses. Totals are kept incrementally
(blocks more than 100 deep are summed once). `latestReward`: what the staker
of the tip block received (coinbase + coinstake, gas refunds excluded),
`subsidy` the coins created by the block, `fees = reward - subsidy`.

### Daily charts

Every daily series is an array oldest first, one entry per UTC day that has
blocks; `timestamp` is the day's start. Optional `?days=N` returns the last N
days.

Source: the indexer's `statistics_daily` table when it exists and has rows
(one row per day, maintained per block by the indexer's statistics service).
Metrics that table does not have come from the API's incremental redis store
(days computed once from height-indexed tables, unsettled latest day(s)
recomputed every 2 minutes): `difficulty`, `gasRefunds`, `contractCalls`,
`failedContractCalls`, the `wrc20`/`wrc721` split of new contracts and token
transfers, and `/stats/daily-new-tokens`. For days the store has not computed
yet (its first backfill), those are read per day through the height-range
indexes of `token_transfer`, `contract`, `evm_receipt` and `header` (cached 2
minutes); only `gasRefunds` is then `null`. Without `statistics_daily`,
everything comes from the store as before.

With `statistics_daily`, `transactions` counts only ordinary transactions
(coinbase, coinstake and condensing transactions excluded), `averageFee` is
`fees / transactions`, and `/stats/daily-token-transfers` `total` also counts
WRC1155 transfers. The legacy series `/stats/daily-transactions`,
`/stats/address-growth` (running sum of `new_addresses`), `/stats/daily-supply`
and `/stats/daily-stakers` keep their shapes and are served from
`statistics_daily` too; their unbounded background recomputation is skipped.

| Path | Fields |
|---|---|
| `/stats/daily-blocks` | `blocks`, `averageBlockTime`, `difficulty`, `size` |
| `/stats/daily-block-size` | `blocks`, `totalSize`, `averageSize` (bytes) |
| `/stats/daily-block-time` | `blocks`, `averageBlockTime` (seconds) |
| `/stats/daily-fees` | `transactions`, `fees`, `gasRefunds`, `averageFee` (satoshi; fees net of gas refunds; average over non-reward transactions) |
| `/stats/daily-gas-used` | `contractCalls`, `failedContractCalls`, `gasUsed` |
| `/stats/daily-new-contracts` | `contracts`, `wrc20`, `wrc721` |
| `/stats/daily-active-addresses` | `activeAddresses` (distinct senders/receivers), `newAddresses` |
| `/stats/daily-token-transfers` | `wrc20`, `wrc721`, `total` |
| `/stats/daily-new-tokens` | `wrc20`, `wrc721` |
| `/stats/daily-staking-rewards` | `blocks`, `stakedBlocks`, `stakers`, `rewards`, `minted`, `fees`, `averageReward` (satoshi) |

## WRC20 and WRC721 tokens

### `GET /wrc20/:token`

```json
{
  "address": "40hex", "addressHex": "40hex", "type": "wrc20",
  "name": "...", "symbol": "...", "decimals": 8, "totalSupply": "...", "version": null,
  "holders": 1, "transfers": 3,
  "creator": "address", "creationTransaction": "64hex", "creationBlockHeight": 2414, "creationTimestamp": 1796306245,
  "verified": false, "verifiedName": null, "verifiedMatch": null
}
```

### `GET /wrc721/:token`

Same contract fields with `"type": "wrc721"`, `name`, `symbol`, `totalSupply`,
`tokens` (owned, not burned), `holders`, `transfers`.

### `GET /wrc721/:token/holders`

Paginated (max 100): `{"totalCount", "list": [{"address", "addressHex"?, "count", "percentage"}]}`.

### `GET /wrc721/:token/inventory`

Paginated (max 100), by token id:
`{"totalCount", "tokens": [{"tokenId": "64hex", "tokenIdDecimal": "1", "owner", "ownerHex"?}]}`.

### `GET /wrc721/:token/transfers` and `GET /wrc721/transfers`

Paginated (max 100), newest first; per-token list also accepts the block
filter and `?tokenId=` (decimal or `0x` hex).

```json
{"totalCount": 2, "transactions": [{
  "transactionId": "64hex", "outputIndex": 0, "logIndex": 0,
  "blockHeight": 5686, "blockHash": "64hex", "timestamp": 1796407085,
  "token": {"address": "40hex", "name": "...", "symbol": "..."},
  "from": "address" | null, "to": "address" | null,
  "tokenId": "64hex", "tokenIdDecimal": "1"
}]}
```

`from: null` is a mint, `to: null` a burn. Contract counterparties also carry
`fromHex`/`toHex`.

### `GET /wrc721/:token/token/:tokenId`

`{"contract", "tokenId", "tokenIdDecimal", "exists", "burned", "owner", "tokenURI", "transferCount", "transfers": [latest 25]}`
(`tokenURI` is read from the contract through the node, `null` if it fails).

## Address additions and CSV export

### `GET /address/:address`

Now also returns `firstTransaction` and `lastTransaction`:
`{"id": "64hex", "blockHeight", "timestamp"} | null` (confirmed transactions
that changed the WAGE balance). `transactionCount`, `wrc20Balances` and
`wrc721Balances` were already part of the response.

For a single address, `totalReceived`, `totalSent` (and so `balance`),
`firstTransaction` and `lastTransaction` are read from the indexer's
`address_summary` row when the table exists and the address has no balance
change newer than the statistics service's processed height (no mempool
change either); otherwise they are aggregated from `balance_change` as before.
The values are the same either way.

### `GET /address/:address/wrc721-tokens`

Paginated (max 100) NFTs owned:
`{"totalCount", "tokens": [{"address", "addressHex", "name", "symbol", "tokenId", "tokenIdDecimal"}]}`.

### `GET /address/:address/export/:kind`

`kind`: `txs`, `wrc20-transfers` or `wrc721-transfers`. Streams a UTF-8 CSV
(with BOM) download, newest first. Parameters: `limit` (default and maximum
`csvExport.maxRows`, 5000), `fromBlock`, `toBlock`. Rate limited per IP
(`csvExport.ratelimit`, default 20 per 10 minutes). `txs` needs a single
address.

* `txs`: `TxHash, BlockHeight, UnixTimestamp, DateTime (UTC), Type (transfer|coinbase|coinstake), Value_IN (WAGE), Value_OUT (WAGE), TxnFee (WAGE)`
* `wrc20-transfers`: `TxHash, BlockHeight, UnixTimestamp, DateTime (UTC), From, To, Direction (IN|OUT|SELF), Value, TokenName, TokenSymbol, ContractAddress`
* `wrc721-transfers`: as above with `TokenId` instead of `Value`

Token names and symbols are escaped against spreadsheet formula injection.

## Indexer extras

Endpoints and fields backed by the tables of the indexer's 2026-12-07
migration (`evm_internal_transaction`, `token_transfer`, `address_summary`,
`statistics_daily`, `mempool_transaction`, `forked_block`, block economics and
contract creator columns). The API detects them at runtime (cached 10
minutes): on an older database the list endpoints return
`{"totalCount": 0, ...: []}`, the per-address token transfer endpoints return
404, and the extra fields are omitted or `null`. Block economics and address
summaries are used only up to the statistics service's processed height
(`MAX(statistics_daily.last_height)`), which lags the tip by up to 500 blocks
during the initial sync.

### Internal transactions

Value moved by contract executions. The node does not record call traces, so
the indexer reconstructs them from condensing (OP_SPEND) transactions: net
per-address balance changes, senders paired with receivers. With several
senders and receivers the split is approximate (`approximate: true`).
Zero-value calls and delegatecalls are not visible.

* `GET /tx/:id/internal`: internal transactions of a transaction (the contract
  transaction that caused them, or the condensing transaction that carried
  them), by `position`. Paginated (default 100, max 100). 404 for an unknown
  transaction.

  ```json
  {"id": "64hex", "totalCount": 1, "approximate": false, "transactions": [<internal>]}
  ```

* `GET /address/:address/internal-txs`, `GET /contract/:contract/internal-txs`:
  sent or received by the address, newest first. Paginated (default 25, max
  100); `fromBlock`/`toBlock`/`fromTime`/`toTime` filters.
* `GET /txs/internal`: every internal transaction, newest first. Paginated
  (default 25, max 100), block filters; the unfiltered total is cached for 60
  seconds.

`<internal>`:

```json
{
  "transactionId": "64hex (parent contract transaction)",
  "carrierTransactionId": "64hex (condensing transaction) | null",
  "position": 0, "blockHeight": 2327, "blockHash": "64hex", "timestamp": 1796303560,
  "type": "call" | "create" | "refund",
  "from": "40hex contract or base58 address", "fromIsContract": true,
  "to": "base58 address or 40hex contract", "toIsContract": false,
  "value": "12345", "success": true, "approximate": false
}
```

`refund` returns the value of a failed call (`success: false`); `create` marks a
contract created by a contract (value usually 0, always approximate).

### Decoded token transfers

From `token_transfer` (Transfer events decoded by the indexer at block
connect). Every list is newest first; paginated (default 25, max 100) with
block filters.

* `GET /address/:address/wrc20-transfers`, `GET /address/:address/wrc721-transfers`:
  transfers from or to the address (base58 pubkeyhash addresses; others have
  none), complete (no window cap). `?token=<40hex>` restricts to one token.
* `GET /contract/:contract/wrc20-transfers`, `GET /contract/:contract/wrc721-transfers`:
  the same for tokens held by a contract.
* `GET /wrc20/:token/transfers`: transfers of one WRC20 token (total cached
  60 seconds without block filter).
* `GET /wrc721/:token/transfers` and `GET /wrc721/transfers` keep their shape
  and now read `token_transfer` when it exists (`reversed=false` still reads
  the event logs oldest first).

```json
{
  "totalCount": 9,
  "transactions": [{
    "transactionId": "64hex", "outputIndex": 1, "logIndex": 0,
    "blockHeight": 2425, "blockHash": "64hex", "timestamp": 1796306565,
    "token": {"address": "40hex", "name": "E2E Token", "symbol": "E2E", "decimals": 8},
    "from": "base58 | 40hex contract | null (mint)", "fromHex": "40hex (contracts only)",
    "to": "base58 | 40hex contract | null (burn)", "toHex": "40hex (contracts only)",
    "value": "100000000",
    "direction": "in" | "out" | "self"
  }]
}
```

WRC721 rows carry `tokenId` (64 hex) and `tokenIdDecimal` instead of `value`,
and `token` has no `decimals`. `direction` is present on the per-address and
per-contract lists only.

### Blocks

`GET /block/:block`, and every row of `GET /blocks`, `GET /block/list`,
`GET /recent-blocks`, add once the block is processed by the statistics service:

| Field | Meaning |
|---|---|
| `fees` | transaction fees paid in the block, net of gas refunds (satoshi string) |
| `minted` | new coins: `reward - fees` (satoshi string) |
| `gasUsed` | gas used by the block's contract executions (number) |
| `stakeWeight` | value of the staked coinstake inputs, `"0"` for proof-of-work blocks (satoshi string) |

`reward` (coinbase + coinstake net, gas refunds excluded) is then read from
the same row instead of being recomputed from the outputs.

### `GET /blocks/forked`

Blocks the indexer disconnected in a reorg, newest first. Paginated (default
25, max 100).

```json
{
  "totalCount": 1,
  "blocks": [{
    "hash": "64hex", "height": 7007, "timestamp": 1796340000,
    "size": 619, "weight": 2476, "transactionCount": 2, "contractTransactionCount": 0,
    "miner": "base58 | null", "reward": "6000000000", "detectedAt": 1796600000,
    "canonicalHash": "64hex of the block now at that height | null"
  }]
}
```

`timestamp` is `null` when the header had already been replaced when the fork
was detected.

### `GET /contract/:contract`

Adds the creator and lifecycle:

```json
{
  "creator": "base58 | 40hex (created by a contract) | null",
  "creatorIsContract": false,
  "creationTransaction": "64hex | null", "creationOutputIndex": 1,
  "creationBlockHeight": 2323, "creationTimestamp": 1796303485,
  "creationApproximate": false,
  "destructed": false, "destructHeight": null
}
```

From the indexer's contract columns when present (`creationApproximate` is
true for contracts created by contracts: the creating transaction is the first
one in which they appear; `destructHeight` is exact while the indexer follows
the tip). On an older database the creator comes from the contract's first
receipt and `destructed` is `null`. `GET /wrc20/:token` and
`GET /wrc721/:token` use the same source for `creator` /
`creationTransaction`. A WRC20 contract whose holder statistics have not been
computed yet now reports `holders: 0, transactions: 0` instead of failing.

### `GET /searchlogs`

Unchanged shape. The block filter now applies to the log's own
`block_height` and the count no longer joins the receipts, so the indexer's
`(address, block_height)`, `(address, topic1, block_height)` and
`(topicN, block_height)` indexes serve contract/topic + block-range searches.

## Configuration

`config/config.default.js`:

| Key | Default | Meaning |
|---|---|---|
| `verification.compilerDir` | `run/solc` | compiler binary cache |
| `verification.compilerListURL`, `compilerBaseURL` | binaries.soliditylang.org | compiler source |
| `verification.minCompilerVersion` | `0.4.11` | oldest accepted release |
| `verification.maxCachedCompilers` | 20 | binaries kept (least recently used removed) |
| `verification.maxCompilerBytes` | 64 MiB | |
| `verification.maxSourceBytes`, `maxSourceFiles` | 2 MiB, 400 | per request |
| `verification.compileTimeout` | 90 s | child process killed after |
| `verification.compileMemoryMB` | 1536 | child heap limit |
| `verification.maxConcurrent` | 1 | compilations per worker |
| `verification.ratelimit` | 10 / 10 min | per IP |
| `csvExport.maxRows`, `csvExport.ratelimit` | 5000, 20 / 10 min | |
| `statistics.daysPerRun` | 60 | settled days computed per 2-minute cycle |
| `bodyParser.jsonLimit` | `3mb` | verification bodies |
| `disableTableUpdates` | false | skip rich_list/wrc20_statistics rewrites (second instance on a shared database) |

Database: the API owns two tables, created by
[`verified-contract.sql`](verified-contract.sql) (`CREATE TABLE IF NOT EXISTS`):
`verified_contract` and `verified_contract_source`. Run `npm run prepare-runtime`
before starting on newer Node versions.
