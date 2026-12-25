# DigiWage Explorer API Documentation

* [Pagination Parameters](#pagination-parameters)
* [Block / Timestamp Filter Parameters](#block--timestamp-filter-parameters)

Examples in the docs are real responses: block and chain examples come from DigiWage mainnet, address, transaction, contract and token examples from DigiWage testnet (`t...` addresses). Amounts are in the smallest unit (1 WAGE = 100000000).

* [Blockchain](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/blockchain.md)
  * [Blockchain Information](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/blockchain.md#Blockchain-Information)
  * [Supply](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/blockchain.md#Supply)
  * [Total Max Supply](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/blockchain.md#Total-Max-Supply)
* [Block](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/block.md)
  * [Block Information](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/block.md#Block-Information)
  * [Blocks of Date](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/block.md#Blocks-of-Date)
  * [Recent Blocks](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/block.md#Recent-Blocks)
* [Transaction](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/transaction.md)
  * [Transaction Information](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/transaction.md#Transaction-Information)
  * [Raw Transaction](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/transaction.md#Raw-Transaction)
  * [Send Raw Transaction](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/transaction.md#Send-Raw-Transaction)
* [Address](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md)
  * [Address Information](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-Information)
  * [Address Balance](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-Balance)
  * [Address Transactions](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-Transactions)
  * [Address Basic Transactions](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-Basic-Transactions)
  * [Address Contract Transactions](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-Contract-Transactions)
  * [Address WRC20 Token Transactions](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-WRC20-Token-Transactions)
  * [Address UTXO List](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-UTXO-List)
  * [Address Balance History](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-Balance-History)
  * [Address WRC20 Balance History](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/address.md#Address-WRC20-Balance-History)
* [Contract](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md)
  * [Contract Information](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md#Contract-Information)
  * [Contract Transactions](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md#Contract-Transactions)
  * [Contract Basic Transactions](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md#Contract-Basic-Transactions)
  * [Call Contract](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md#Call-Contract)
  * [Search Logs](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md#Search-Logs)
* [WRC20](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md)
  * [WRC20 list](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md#WRC20-list)
  * [WRC20 Transaction list](https://github.com/digiwage/digiwage-explorer-api/blob/main/doc/contract.md#WRC20-Transaction-list)
* [Explorer endpoints](doc/explorer.md)
  * [Contract verification](doc/explorer.md#contract-verification): `POST /contract/:contract/verify`, `GET /contract/:contract/source`, `GET /contract/:contract/abi`, `GET /contracts/verified`, `GET /compilers`
  * [Decoding](doc/explorer.md#decoding): `GET /tx/:id/decoded`, `GET /misc/method/:selector`, `GET /misc/event/:topic`
  * [Pending transactions](doc/explorer.md#pending-transactions): `GET /txs/pending`
  * [Search](doc/explorer.md#search): `GET /search?q=`
  * [Statistics](doc/explorer.md#statistics): `GET /stats/summary`, `GET /stats/daily-*`
  * [WRC20 and WRC721 tokens](doc/explorer.md#wrc20-and-wrc721-tokens): `GET /wrc20/:token`, `GET /wrc721/:token[/holders|/inventory|/transfers|/token/:tokenId]`, `GET /wrc721/transfers`
  * [Address additions and CSV export](doc/explorer.md#address-additions-and-csv-export): `GET /address/:address/wrc721-tokens`, `GET /address/:address/export/:kind`
  * [Indexer extras](doc/explorer.md#indexer-extras): `GET /tx/:id/internal`, `GET /address/:address/internal-txs`, `GET /contract/:contract/internal-txs`, `GET /txs/internal`, `GET /address/:address/wrc20-transfers`, `GET /address/:address/wrc721-transfers`, `GET /contract/:contract/wrc20-transfers`, `GET /contract/:contract/wrc721-transfers`, `GET /wrc20/:token/transfers`, `GET /blocks/forked`; block economics and contract creator fields
  * [Configuration](doc/explorer.md#configuration)


## API Endpoint
Public REST API base URLs are deployment configuration, not chain parameters. Set `DWE_PUBLIC_API_BASE_MAINNET` and/or `DWE_PUBLIC_API_BASE_TESTNET` in the UI server runtime environment only after verifying the corresponding HTTPS ingress and network identity. Leave unconfigured networks unpublished. These values describe the public REST ingress; do not substitute the internal API connection URL or the limited browser proxy.


### Public read-only ingress profile

The accepted DigiWage public ingress exposes discovery at the configured base URL and only `GET`/`HEAD` for `info`, `block/{height-or-hash}`, `tx/{txid}`, and `address/{address}` relative to that base. Query parameters and writes are denied. Rate limits apply. All other resources and pagination/filter parameters in this reference are internal capabilities, not promises of public access. Deployments may expose fewer capabilities.

## Pagination Parameters

You may use one of 3 forms below, all indices count from 0, maximum 100 records per page:
* `limit=20&offset=40`
* `from=40&to=59`
* `pageSize=20&page=2`


## Block / Timestamp Filter Parameters

These params are available in some transaction list queries,
records are picked only when `fromBlock <= blockHeight <= toBlock`, `fromTime <= blockTimestamp <= toTime`.

<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Type</th>
            <th>Description</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td><code>fromBlock</code></td>
            <td>Number (optional)</td>
            <td>Search blocks from height</td>
        </tr>
        <tr>
            <td><code>toBlock</code></td>
            <td>Number (optional)</td>
            <td>Search blocks until height</td>
        </tr>
        <tr>
            <td><code>fromTime</code></td>
            <td>ISO 8601 Date String (optional)</td>
            <td>Search blocks from timestamp</td>
        </tr>
        <tr>
            <td><code>toTime</code></td>
            <td>ISO 8601 Date String (optional)</td>
            <td>Search blocks until timestamp</td>
        </tr>
    </tbody>
</table>
