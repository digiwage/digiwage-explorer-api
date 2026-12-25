# Address API

- [Address API](#address-api)
  - [Address Information](#address-information)
  - [Address Balance](#address-balance)
  - [Address Transactions](#address-transactions)
  - [Address Basic Transactions](#address-basic-transactions)
  - [Address Contract Transactions](#address-contract-transactions)
  - [Address WRC20 Token Transactions](#address-wrc20-token-transactions)
  - [Address UTXO List](#address-utxo-list)
  - [Paginated Address UTXOs](#paginated-address-utxos)
  - [Address UTXO CSV Export](#address-utxo-csv-export)
  - [Address Balance History](#address-balance-history)
  - [Address WRC20 Balance History](#address-wrc20-balance-history)


## Address Information

**Request URL**
```
GET /address/:address
```

**Request**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s
```

**Response**
```json
{
  "balance": "133941040",
  "totalReceived": "303709360",
  "totalSent": "169768320",
  "unconfirmed": "0",
  "staking": "0",
  "mature": "133941040",
  "wrc20Balances": [
    {
      "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "name": "E2E Token",
      "symbol": "E2E",
      "decimals": 8,
      "balance": "98750000000",
      "unconfirmed": {
        "received": "0",
        "sent": "0"
      }
    }
  ],
  "wrc721Balances": [],
  "ranking": 227,
  "transactionCount": 7,
  "blocksMined": 0,
  "firstTransaction": {
    "id": "6bf80fcd22d1efbe911c58e7b661199f30455a92dee686dc1d9390352ff23e6e",
    "blockHeight": 33891,
    "timestamp": 1797277240
  },
  "lastTransaction": {
    "id": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
    "blockHeight": 33896,
    "timestamp": 1797277560
  }
}
```


## Address Balance

**Request URL**
```
GET /address/:address/balance
GET /address/:address/balance/:category
GET /address/:address/balance/total-received
GET /address/:address/balance/total-sent
GET /address/:address/balance/unconfirmed
GET /address/:address/balance/staking
GET /address/:address/balance/mature
```

**Request**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/balance
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/balance/total-received
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/balance/total-sent
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/balance/unconfirmed
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/balance/staking
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/balance/mature
```

**Response**
```
133941040
```


## Address Transactions
Returns all transaction ids the address related to.

**Request URL**
```
GET /address/:address/txs
```

**Request Parameters**
<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Default</th>
            <th>Description</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Pagination-Parameters">
                Pagination Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Block--Timestamp-Filter-Parameters">
                Block / Timestamp Filter Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td>
              <code>reversed</code>
            </td>
            <td>
              <code>true</code>
            </td>
            <td>Return records reversed</td>
        </tr>
    </tbody>
</table>

**Request**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/txs?limit=10&offset=0&reversed=false
```

**Response**
```json
{
  "totalCount": 7,
  "transactions": [
    "6bf80fcd22d1efbe911c58e7b661199f30455a92dee686dc1d9390352ff23e6e",
    "2ae9941e6eed9165a37a18c1146f5cace815f59b2ed2776d167169f8c3985178",
    "aaec0bb9b8b097857ec41e81e1450b9773cb8d5082a71b8c3751794d220c3b55",
    "84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7",
    "027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d"
  ]
}
```


## Address Basic Transactions
Returns all transactions the address changes its DIGIWAGE balance.

**Request URL**
```
GET /address/:address/basic-txs
```

**Request Parameters**
<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Default</th>
            <th>Description</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Pagination-Parameters">
                Pagination Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Block--Timestamp-Filter-Parameters">
                Block / Timestamp Filter Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td>
              <code>reversed</code>
            </td>
            <td>
              <code>true</code>
            </td>
            <td>Return records reversed</td>
        </tr>
    </tbody>
</table>

**Request**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/basic-txs?limit=5&offset=0&fromBlock=33000&toBlock=34000
```

**Response**
```json
{
  "totalCount": 6,
  "transactions": [
    {
      "id": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
      "blockHeight": 33896,
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "timestamp": 1797277560,
      "confirmations": 31265,
      "amount": "-3543920",
      "inputValue": "133775600",
      "outputValue": "130231680",
      "refundValue": "0",
      "fees": "3543920",
      "type": "contract"
    },
    {
      "id": "51b870ecdda5112e33670fd1e6a8d252a37c2858af3f27e803f429588a58fddb",
      "blockHeight": 33896,
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "timestamp": 1797277560,
      "confirmations": 31265,
      "amount": "1357280",
      "inputValue": "61333000000",
      "outputValue": "67336543920",
      "refundValue": "0",
      "fees": "-6002186640",
      "type": "gas-refund"
    },
    {
      "id": "027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d",
      "blockHeight": 33893,
      "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
      "timestamp": 1797277335,
      "confirmations": 31268,
      "amount": "-116133600",
      "inputValue": "249909200",
      "outputValue": "243775600",
      "refundValue": "0",
      "fees": "6133600",
      "type": "contract"
    },
    {
      "id": "84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7",
      "blockHeight": 33893,
      "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
      "timestamp": 1797277335,
      "confirmations": 31268,
      "amount": "-50090800",
      "inputValue": "300000000",
      "outputValue": "299909200",
      "refundValue": "0",
      "fees": "90800",
      "type": "send"
    },
    {
      "id": "aaec0bb9b8b097857ec41e81e1450b9773cb8d5082a71b8c3751794d220c3b55",
      "blockHeight": 33893,
      "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
      "timestamp": 1797277335,
      "confirmations": 31268,
      "amount": "2352080",
      "inputValue": "61310000000",
      "outputValue": "67316224400",
      "refundValue": "0",
      "fees": "-6003872320",
      "type": "gas-refund"
    }
  ]
}
```


## Address Contract Transactions
Returns all transactions the address calls a contract.

**Request URL**
```
GET /address/:address/contract-txs
GET /address/:address/contract-txs/:contract
```

**Request Parameters**
<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Default</th>
            <th>Description</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Pagination-Parameters">
                Pagination Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Block--Timestamp-Filter-Parameters">
                Block / Timestamp Filter Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td>
              <code>reversed</code>
            </td>
            <td>
              <code>true</code>
            </td>
            <td>Return records reversed</td>
        </tr>
    </tbody>
</table>

**Request #1**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/contract-txs/60484f3f37345afd33b9e5a3319faf2127f7ae5d?limit=3&offset=0
```

**Response #1**
```json
{
  "totalCount": 1,
  "transactions": [
    {
      "transactionId": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
      "outputIndex": 0,
      "blockHeight": 33896,
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "timestamp": 1797277560,
      "confirmations": 31265,
      "type": "evm_call",
      "gasLimit": 85598,
      "gasPrice": 40,
      "byteCode": "a9059cbb000000000000000000000000ca28ac9c3e17a1fc74d2b0601b3fd12a727aa1b0000000000000000000000000000000000000000000000000000000004a817c80",
      "outputValue": "0",
      "outputAddress": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "outputAddressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "sender": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "gasUsed": 51666,
      "contractAddress": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "contractAddressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "excepted": "None",
      "exceptedMessage": "",
      "evmLogs": [
        {
          "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "topics": [
            "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
            "000000000000000000000000742dc80fe76f65ae71d9e38b5448e845c1044c23",
            "000000000000000000000000ca28ac9c3e17a1fc74d2b0601b3fd12a727aa1b0"
          ],
          "data": "000000000000000000000000000000000000000000000000000000004a817c80"
        }
      ]
    }
  ]
}
```

**Request #2**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/contract-txs?limit=3&offset=0&fromBlock=33000&toBlock=34000
```

**Response #2**
```json
{
  "totalCount": 2,
  "transactions": [
    {
      "transactionId": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
      "outputIndex": 0,
      "blockHeight": 33896,
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "timestamp": 1797277560,
      "confirmations": 31265,
      "type": "evm_call",
      "gasLimit": 85598,
      "gasPrice": 40,
      "byteCode": "a9059cbb000000000000000000000000ca28ac9c3e17a1fc74d2b0601b3fd12a727aa1b0000000000000000000000000000000000000000000000000000000004a817c80",
      "outputValue": "0",
      "outputAddress": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "outputAddressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "sender": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "gasUsed": 51666,
      "contractAddress": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "contractAddressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "excepted": "None",
      "exceptedMessage": "",
      "evmLogs": [
        {
          "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "topics": [
            "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
            "000000000000000000000000742dc80fe76f65ae71d9e38b5448e845c1044c23",
            "000000000000000000000000ca28ac9c3e17a1fc74d2b0601b3fd12a727aa1b0"
          ],
          "data": "000000000000000000000000000000000000000000000000000000004a817c80"
        }
      ]
    },
    {
      "transactionId": "027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d",
      "outputIndex": 0,
      "blockHeight": 33893,
      "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
      "timestamp": 1797277335,
      "confirmations": 31268,
      "type": "evm_call",
      "gasLimit": 150000,
      "gasPrice": 40,
      "byteCode": "e8a56cc10000000000000000000000002ce95cf91116de7557f37a2b9ebcfdc7fd839bdb000000000000000000000000000000000000000000000000000000006b2980c0",
      "outputValue": "100000000",
      "outputAddress": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
      "outputAddressHex": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
      "sender": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "gasUsed": 91198,
      "contractAddress": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
      "contractAddressHex": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
      "excepted": "None",
      "exceptedMessage": "",
      "evmLogs": [
        {
          "address": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
          "addressHex": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
          "topics": [
            "61839f7808d7d76586f50b0e1bdb845be37c2e5f09eba86d68612699d7dbb1f4",
            "0000000000000000000000002ce95cf91116de7557f37a2b9ebcfdc7fd839bdb",
            "000000000000000000000000742dc80fe76f65ae71d9e38b5448e845c1044c23"
          ],
          "data": "0000000000000000000000000000000000000000000000000000000005f5e100000000000000000000000000000000000000000000000000000000006b2980c0"
        }
      ]
    }
  ]
}
```


## Address WRC20 Token Transactions

**Request URL**
```
GET /address/:address/wrc20-txs/:tokenAddress
```

**Request Parameters**
<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Default</th>
            <th>Description</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Pagination-Parameters">
                Pagination Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Block--Timestamp-Filter-Parameters">
                Block / Timestamp Filter Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td>
              <code>reversed</code>
            </td>
            <td>
              <code>true</code>
            </td>
            <td>Return records reversed</td>
        </tr>
    </tbody>
</table>

**Request**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/wrc20-txs/60484f3f37345afd33b9e5a3319faf2127f7ae5d?limit=5&offset=0
```

**Response**
```json
{
  "totalCount": 2,
  "transactions": [
    {
      "transactionId": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
      "outputIndex": 0,
      "blockHeight": 33896,
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "timestamp": 1797277560,
      "confirmations": 31265,
      "from": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "to": "tRMXGdyFwosWtS1JL1KsJ9swFvBRU7gcRo",
      "value": "1250000000",
      "amount": "-1250000000"
    },
    {
      "transactionId": "2ae9941e6eed9165a37a18c1146f5cace815f59b2ed2776d167169f8c3985178",
      "outputIndex": 0,
      "blockHeight": 33891,
      "blockHash": "f3a847587dee3c0740dd95c49a44e3cd30e448abff96dad02662ffc57050ea69",
      "timestamp": 1797277240,
      "confirmations": 31270,
      "from": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
      "to": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "value": "100000000000",
      "amount": "100000000000"
    }
  ]
}
```


## Address UTXO List

Legacy unpaginated endpoint. For large addresses, prefer the paginated endpoint below.

**Request URL**
```
GET /address/:address/utxo
```

**Request**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/utxo
```

**Response**
```json
[
  {
    "transactionId": "aaec0bb9b8b097857ec41e81e1450b9773cb8d5082a71b8c3751794d220c3b55",
    "outputIndex": 3,
    "scriptPubKey": "76a914742dc80fe76f65ae71d9e38b5448e845c1044c2388ac",
    "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
    "value": "2352080",
    "isStake": true,
    "isImmature": false,
    "blockHeight": 33893,
    "confirmations": 31268
  },
  {
    "transactionId": "51b870ecdda5112e33670fd1e6a8d252a37c2858af3f27e803f429588a58fddb",
    "outputIndex": 3,
    "scriptPubKey": "76a914742dc80fe76f65ae71d9e38b5448e845c1044c2388ac",
    "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
    "value": "1357280",
    "isStake": true,
    "isImmature": false,
    "blockHeight": 33896,
    "confirmations": 31265
  },
  {
    "transactionId": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
    "outputIndex": 1,
    "scriptPubKey": "76a914742dc80fe76f65ae71d9e38b5448e845c1044c2388ac",
    "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
    "value": "130231680",
    "isStake": false,
    "isImmature": false,
    "blockHeight": 33896,
    "confirmations": 31265
  }
]
```


## Paginated Address UTXOs

**Request URL**
```
GET /address/:address/utxo-page
```

Available in ordinary indexed deployments. Select one address. Use `page=0&pageSize=25` (default 25, maximum 100). Other supported pagination aliases are described in the README. The result contains `height`, `blockHash`, `totalCount`, `totalValue` (exact atomic-unit string), and `utxos` (an array of output objects). Each response is a live read-only snapshot; consecutive pages can change as blocks arrive.

## Address UTXO CSV Export

**Request URL**
```
GET /address/:address/utxo-export
```

Available in ordinary indexed deployments. Returns a CSV attachment, not JSON, from a single read-only snapshot. The CSV `valueWage` column is in WAGE, not atomic units. The maximum full export is 100,000 outputs; larger requests return HTTP 413. Use paginated UTXO results for larger addresses. The response carries `X-Expected-CSV-Rows`, `X-UTXO-Total-Atomic`, `X-UTXO-Height` and `X-UTXO-Block-Hash` headers. Export rate limits apply.

## Address Balance History

For ordinary indexed deployments the bounded newest-first window at offset zero allows up to 1,000 rows. Other pages retain the ordinary 100-row limit. When ranked history is enabled, an API-issued `anchor` can be reused across pages of the same history query; a stale or invalidated anchor must be refreshed from the first page.

**Request URL**
```
GET /address/:address/balance-history
```

**Request Parameters**
<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Default</th>
            <th>Description</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Pagination-Parameters">
                Pagination Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td>
              <code>reversed</code>
            </td>
            <td>
              <code>true</code>
            </td>
            <td>Return records reversed</td>
        </tr>
    </tbody>
</table>

**Request**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/balance-history?limit=5&offset=0
```

**Response**
```json
{
  "totalCount": 6,
  "transactions": [
    {
      "id": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "blockHeight": 33896,
      "timestamp": 1797277560,
      "amount": "-3543920",
      "balance": "133941040"
    },
    {
      "id": "51b870ecdda5112e33670fd1e6a8d252a37c2858af3f27e803f429588a58fddb",
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "blockHeight": 33896,
      "timestamp": 1797277560,
      "amount": "1357280",
      "balance": "137484960"
    },
    {
      "id": "027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d",
      "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
      "blockHeight": 33893,
      "timestamp": 1797277335,
      "amount": "-116133600",
      "balance": "136127680"
    },
    {
      "id": "84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7",
      "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
      "blockHeight": 33893,
      "timestamp": 1797277335,
      "amount": "-50090800",
      "balance": "252261280"
    },
    {
      "id": "aaec0bb9b8b097857ec41e81e1450b9773cb8d5082a71b8c3751794d220c3b55",
      "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
      "blockHeight": 33893,
      "timestamp": 1797277335,
      "amount": "2352080",
      "balance": "302352080"
    }
  ]
}
```


## Address WRC20 Balance History

**Request URL**
```
GET /address/:address/wrc20-balance-history
GET /address/:address/wrc20-balance-history/:token
```

**Request Parameters**
<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Default</th>
            <th>Description</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td colspan="3">
              <a href="https://github.com/digiwage/digiwage-explorer-api/blob/main/README.md#Pagination-Parameters">
                Pagination Parameters
              </a>
            </td>
        </tr>
        <tr>
            <td>
              <code>reversed</code>
            </td>
            <td>
              <code>true</code>
            </td>
            <td>Return records reversed</td>
        </tr>
    </tbody>
</table>

**Request #1**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/wrc20-balance-history?limit=5&offset=0
```

**Response #1**
```json
{
  "totalCount": 2,
  "transactions": [
    {
      "id": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "blockHeight": 33896,
      "timestamp": 1797277560,
      "tokens": [
        {
          "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "name": "E2E Token",
          "symbol": "E2E",
          "decimals": 8,
          "amount": "-1250000000",
          "balance": "98750000000"
        }
      ]
    },
    {
      "id": "2ae9941e6eed9165a37a18c1146f5cace815f59b2ed2776d167169f8c3985178",
      "blockHash": "f3a847587dee3c0740dd95c49a44e3cd30e448abff96dad02662ffc57050ea69",
      "blockHeight": 33891,
      "timestamp": 1797277240,
      "tokens": [
        {
          "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "name": "E2E Token",
          "symbol": "E2E",
          "decimals": 8,
          "amount": "100000000000",
          "balance": "100000000000"
        }
      ]
    }
  ]
}
```

**Request #2**
```
GET /address/tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s/wrc20-balance-history/60484f3f37345afd33b9e5a3319faf2127f7ae5d?limit=5&offset=0
```

**Response #2**
```json
{
  "totalCount": 2,
  "transactions": [
    {
      "id": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
      "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
      "blockHeight": 33896,
      "timestamp": 1797277560,
      "tokens": [
        {
          "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "name": "E2E Token",
          "symbol": "E2E",
          "decimals": 8,
          "amount": "-1250000000",
          "balance": "98750000000"
        }
      ]
    },
    {
      "id": "2ae9941e6eed9165a37a18c1146f5cace815f59b2ed2776d167169f8c3985178",
      "blockHash": "f3a847587dee3c0740dd95c49a44e3cd30e448abff96dad02662ffc57050ea69",
      "blockHeight": 33891,
      "timestamp": 1797277240,
      "tokens": [
        {
          "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
          "name": "E2E Token",
          "symbol": "E2E",
          "decimals": 8,
          "amount": "100000000000",
          "balance": "100000000000"
        }
      ]
    }
  ]
}
```
