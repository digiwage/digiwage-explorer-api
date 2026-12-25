# Contract API

- [Contract API](#contract-api)
  - [Contract Information](#contract-information)
  - [Contract Transactions](#contract-transactions)
  - [Contract Basic Transactions](#contract-basic-transactions)
  - [Call Contract](#call-contract)
  - [Search Logs](#search-logs)


## Contract Information

**Request URL**
```
GET /contract/:contract
```

**Request**
```
GET /contract/60484f3f37345afd33b9e5a3319faf2127f7ae5d
```

**Response**
```json
{
  "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
  "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
  "vm": "evm",
  "type": "wrc20",
  "bytecode": "608060405234801561000f575f80fd5b5060043610610090575f3560e01c8063313ce56711610063578063313ce567146100ff57806370a082311461011957806395d89b4114610138578063a9059cbb14610140578063dd62ed3e14610153575f80fd5b806306fdde0314610094578063095ea7b3146100b257806318160ddd146100d557806323b872dd146100ec575b5f80fd5b61009c61017d565b6040516100a99190610443565b60405180910390f35b6100c56100c03660046104a9565b610208565b60405190151581526020016100a9565b6100de60025481565b6040519081526020016100a9565b6100c56100fa3660046104d1565b610274565b610107600881565b60405160ff90911681526020016100a9565b6100de61012736600461050b565b60036020525f908152604090205481565b61009c610324565b6100c561014e3660046104a9565b610331565b6100de61016136600461052b565b600460209081525f928352604080842090915290825290205481565b5f80546101899061055c565b80601f01602080910402602001604051908101604052809291908181526020018280546101b59061055c565b80156102005780601f106101d757610100808354040283529160200191610200565b820191905f5260205f20905b8154815290600101906020018083116101e357829003601f168201915b505050505081565b335f8181526004602090815260408083206001600160a01b038716808552925280832085905551919290917f8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925906102629086815260200190565b60405180910390a35060015b92915050565b6001600160a01b0383165f908152600460209081526040808320338452909152812054828110156102d85760405162461bcd60e51b8152602060048201526009602482015268616c6c6f77616e636560b81b60448201526064015b60405180910390fd5b5f19811461030e576102ea83826105a8565b6001600160a01b0386165f9081526004602090815260408083203384529091529020555b610319858585610346565b506001949350505050565b600180546101899061055c565b5f61033d338484610346565b50600192915050565b6001600160a01b0383165f908152600360205260409020548111156103975760405162461bcd60e51b815260206004820152600760248201526662616c616e636560c81b60448201526064016102cf565b6001600160a01b0383165f90815260036020526040812080548392906103be9084906105a8565b90915550506001600160a01b0382165f90815260036020526040812080548392906103ea9084906105bb565b92505081905550816001600160a01b0316836001600160a01b03167fddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef8360405161043691815260200190565b60405180910390a3505050565b602081525f82518060208401525f5b8181101561046f5760208186018101516040868401015201610452565b505f604082850101526040601f19601f83011684010191505092915050565b80356001600160a01b03811681146104a4575f80fd5b919050565b5f80604083850312156104ba575f80fd5b6104c38361048e565b946020939093013593505050565b5f805f606084860312156104e3575f80fd5b6104ec8461048e565b92506104fa6020850161048e565b929592945050506040919091013590565b5f6020828403121561051b575f80fd5b6105248261048e565b9392505050565b5f806040838503121561053c575f80fd5b6105458361048e565b91506105536020840161048e565b90509250929050565b600181811c9082168061057057607f821691505b60208210810361058e57634e487b7160e01b5f52602260045260245ffd5b50919050565b634e487b7160e01b5f52601160045260245ffd5b8181038181111561026e5761026e610594565b8082018082111561026e5761026e61059456fea26469706673582212201a3885ce75870e3220d029d9cb78f048e19f5e04d8036c480420ee226ff3bf4964736f6c634300081a0033",
  "wrc20": {
    "name": "E2E Token",
    "symbol": "E2E",
    "decimals": 8,
    "totalSupply": "100000000000000",
    "version": null,
    "holders": 8,
    "transactions": 8
  },
  "balance": "0",
  "totalReceived": "0",
  "totalSent": "0",
  "unconfirmed": "0",
  "wrc20Balances": [],
  "wrc721Balances": [],
  "transactionCount": 8,
  "creator": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
  "creatorIsContract": false,
  "creationTransaction": "457914a72867b453daa4d1911dae0d0baad883c9b3cd52d8808906b817dde75a",
  "creationOutputIndex": 0,
  "creationBlockHeight": 33393,
  "creationTimestamp": 1797261740,
  "creationApproximate": false,
  "destructed": false,
  "destructHeight": null
}
```


## Contract Transactions

**Request URL**
```
GET /contract/:contract/txs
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
GET /contract/60484f3f37345afd33b9e5a3319faf2127f7ae5d/txs?limit=10&offset=0
```

**Response**
```json
{
  "totalCount": 8,
  "transactions": [
    "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
    "2ae9941e6eed9165a37a18c1146f5cace815f59b2ed2776d167169f8c3985178",
    "20643cca1a1be27cef05b79f18677b4d2a17194d7b57f2505d40252469c6226d",
    "3ef98495d0eb1e3e08e3dcb45a1dcbf87af8061f60db35b6c0de872e5f335be5",
    "f42f086fab2bceece767bb754b050a3f837cff174a3d1725aa7342113c5ddd4a",
    "c46eb4c10516a8405cabc88806b5310cc77484b6ea77719df8cc9ee5956c3294",
    "227ed308856f0ded03eff9971113243454b3e2f1e2048814f42e08d1001d3225",
    "457914a72867b453daa4d1911dae0d0baad883c9b3cd52d8808906b817dde75a"
  ]
}
```


## Contract Basic Transactions
List of transactions the contract is called.

**Request URL**
```
GET /contract/:contract/basic-txs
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
GET /contract/60484f3f37345afd33b9e5a3319faf2127f7ae5d/basic-txs?limit=3&offset=0
```

**Response**
```json
{
  "totalCount": 8,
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
      "transactionId": "2ae9941e6eed9165a37a18c1146f5cace815f59b2ed2776d167169f8c3985178",
      "outputIndex": 0,
      "blockHeight": 33891,
      "blockHash": "f3a847587dee3c0740dd95c49a44e3cd30e448abff96dad02662ffc57050ea69",
      "timestamp": 1797277240,
      "confirmations": 31270,
      "type": "evm_call",
      "gasLimit": 100000,
      "gasPrice": 40,
      "byteCode": "a9059cbb000000000000000000000000742dc80fe76f65ae71d9e38b5448e845c1044c23000000000000000000000000000000000000000000000000000000174876e800",
      "outputValue": "0",
      "sender": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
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
            "0000000000000000000000007dcd4872219a4e3dc905878687ad093cac8991fd",
            "000000000000000000000000742dc80fe76f65ae71d9e38b5448e845c1044c23"
          ],
          "data": "000000000000000000000000000000000000000000000000000000174876e800"
        }
      ]
    },
    {
      "transactionId": "20643cca1a1be27cef05b79f18677b4d2a17194d7b57f2505d40252469c6226d",
      "outputIndex": 0,
      "blockHeight": 33855,
      "blockHash": "1bf9f6015f5fa89e250b4567619b6e3cf0620e0b13cff0c960540dea04ccea48",
      "timestamp": 1797275995,
      "confirmations": 31306,
      "type": "evm_call",
      "gasLimit": 85598,
      "gasPrice": 40,
      "byteCode": "a9059cbb0000000000000000000000008cceb24bc760432e9366351fb2cadcaab74c8cdc000000000000000000000000000000000000000000000000000000004a817c80",
      "outputValue": "0",
      "sender": "tRMSfZwg8fhmPcKGMao5ngtvhJKzigfJDt",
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
            "000000000000000000000000ca24d49b4ba604ccca28b72117ba63222aa55087",
            "0000000000000000000000008cceb24bc760432e9366351fb2cadcaab74c8cdc"
          ],
          "data": "000000000000000000000000000000000000000000000000000000004a817c80"
        }
      ]
    }
  ]
}
```


## Call Contract
Returns RPC `callcontract` result.

**Request URL**
```
GET /contract/:contract/call
```

**Request Parameters**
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
            <td>
              <code>date</code>
            </td>
            <td>
              String
            </td>
            <td>Hexadecimal data to send to contract</td>
        </tr>
        <tr>
            <td>
              <code>sender</code>
            </td>
            <td>
              String (optional)
            </td>
            <td>Base58 P2PKH or 20-byte hexadecimal sender address</td>
        </tr>
    </tbody>
</table>

**Request**
```
GET /contract/60484f3f37345afd33b9e5a3319faf2127f7ae5d/call?data=313ce567
```

**Response**
```json
{
  "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
  "executionResult": {
    "gasUsed": 21267,
    "excepted": "None",
    "newAddress": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
    "output": "0000000000000000000000000000000000000000000000000000000000000008",
    "codeDeposit": 0,
    "gasRefunded": 0,
    "depositSize": 0,
    "gasForDeposit": 0,
    "exceptedMessage": ""
  },
  "transactionReceipt": {
    "stateRoot": "8bccb57d65d243a560d9744b5ddb44ab255f582c15646b7820f3f48660f57ae1",
    "utxoRoot": "e5b8a3eb58c4c4e191a1224606fa7a8bad0ecbcb5c7a7506c858b544c0b5d2ba",
    "gasUsed": 21267,
    "bloom": "00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
    "log": []
  }
}
```


## Search Logs

**Request URL**
```
GET /searchlogs
```

**Request Parameters**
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
              <code>contract</code>
            </td>
            <td>
              String (optional)
            </td>
            <td>Filter contract address in log</td>
        </tr>
        <tr>
            <td>
              <code>topic1</code>
            </td>
            <td>
              Hexadecimal String (optional)
            </td>
            <td>Filter first topic in log</td>
        </tr>
        <tr>
            <td>
              <code>topic2</code>
            </td>
            <td>
              Hexadecimal String (optional)
            </td>
            <td>Filter second topic in log</td>
        </tr>
        <tr>
            <td>
              <code>topic3</code>
            </td>
            <td>
              Hexadecimal String (optional)
            </td>
            <td>Filter third topic in log</td>
        </tr>
        <tr>
            <td>
              <code>topic4</code>
            </td>
            <td>
              Hexadecimal String (optional)
            </td>
            <td>Filter fourth topic in log</td>
        </tr>
    </tbody>
</table>

**Request**
```
GET /searchlogs?contract=60484f3f37345afd33b9e5a3319faf2127f7ae5d&topic1=ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef&limit=2&offset=0
```

**Response**
```json
{
  "totalCount": 8,
  "logs": [
    {
      "transactionId": "457914a72867b453daa4d1911dae0d0baad883c9b3cd52d8808906b817dde75a",
      "outputIndex": 0,
      "blockHash": "d6e4f189573d0ba6336d9ae6f7c675372a267083e6fe29bd5e8e8369a1e1e523",
      "blockHeight": 33393,
      "timestamp": 1797261740,
      "sender": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
      "contractAddress": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "contractAddressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "topics": [
        "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
        "0000000000000000000000000000000000000000000000000000000000000000",
        "0000000000000000000000007dcd4872219a4e3dc905878687ad093cac8991fd"
      ],
      "data": "00000000000000000000000000000000000000000000000000005af3107a4000"
    },
    {
      "transactionId": "227ed308856f0ded03eff9971113243454b3e2f1e2048814f42e08d1001d3225",
      "outputIndex": 0,
      "blockHash": "e43ddc1c6a85b4bc04547571216010aed4701b317c8bffc86570b8646a73b651",
      "blockHeight": 33395,
      "timestamp": 1797261790,
      "sender": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
      "contractAddress": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "contractAddressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "topics": [
        "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
        "0000000000000000000000007dcd4872219a4e3dc905878687ad093cac8991fd",
        "000000000000000000000000eb1615920f71573eb0636d6edb0e2e4e527bfd6c"
      ],
      "data": "000000000000000000000000000000000000000000000000000000004994f9a0"
    }
  ]
}
```
