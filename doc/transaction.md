# Transaction API

- [Transaction API](#transaction-api)
  - [Transaction Information](#transaction-information)
  - [Raw Transaction](#raw-transaction)
  - [Send Raw Transaction](#send-raw-transaction)


## Transaction Information

**Request URL**
```
GET /tx/:id
```

**Request #1**
```
GET /tx/84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7
```

**Response #1**
```json
{
  "id": "84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7",
  "hash": "84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7",
  "version": 2,
  "lockTime": 0,
  "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
  "inputs": [
    {
      "prevTxId": "6bf80fcd22d1efbe911c58e7b661199f30455a92dee686dc1d9390352ff23e6e",
      "outputIndex": 0,
      "value": "300000000",
      "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "scriptSig": {
        "type": "pubkeyhash",
        "hex": "47304402207130812b67a382a8282a740e95ae176ab6839b4393d653a0313c7e167d22f1b102203972944d536fbde5c3d5c0605469bb559323e5f4425da5519df403e11ce8b780012103abfdd4016c0428cb17602de23d232de62ccf00b24eb60611387c3ca03392dae6",
        "asm": "304402207130812b67a382a8282a740e95ae176ab6839b4393d653a0313c7e167d22f1b102203972944d536fbde5c3d5c0605469bb559323e5f4425da5519df403e11ce8b780[ALL] 03abfdd4016c0428cb17602de23d232de62ccf00b24eb60611387c3ca03392dae6"
      },
      "sequence": 4294967295
    }
  ],
  "outputs": [
    {
      "value": "50000000",
      "address": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
      "scriptPubKey": {
        "type": "pubkeyhash",
        "hex": "76a9147dcd4872219a4e3dc905878687ad093cac8991fd88ac",
        "asm": "OP_DUP OP_HASH160 7dcd4872219a4e3dc905878687ad093cac8991fd OP_EQUALVERIFY OP_CHECKSIG"
      },
      "spentTxId": "17941251f73115c658c3583eb23ef6ea2d8e73110c64349a2c7e9ee602781a56",
      "spentIndex": 1
    },
    {
      "value": "249909200",
      "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "scriptPubKey": {
        "type": "pubkeyhash",
        "hex": "76a914742dc80fe76f65ae71d9e38b5448e845c1044c2388ac",
        "asm": "OP_DUP OP_HASH160 742dc80fe76f65ae71d9e38b5448e845c1044c23 OP_EQUALVERIFY OP_CHECKSIG"
      },
      "spentTxId": "027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d",
      "spentIndex": 0
    }
  ],
  "isCoinbase": false,
  "isCoinstake": false,
  "blockHeight": 33893,
  "confirmations": 31268,
  "timestamp": 1797277335,
  "inputValue": "300000000",
  "outputValue": "299909200",
  "refundValue": "0",
  "fees": "90800",
  "size": 225,
  "weight": 900
}
```

**Request #2**
```
GET /tx/027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d
```

**Response #2**
```json
{
  "id": "027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d",
  "hash": "027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d",
  "version": 2,
  "lockTime": 0,
  "blockHash": "f2c234aacf1dabcdc532ae95ba7d39a22f67aa5712a6f981aef1873f5faf3005",
  "inputs": [
    {
      "prevTxId": "84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7",
      "outputIndex": 1,
      "value": "249909200",
      "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "scriptSig": {
        "type": "pubkeyhash",
        "hex": "47304402202b3175188f9bb57be5626796fc2849a1a3f7782ff1531daf98bd81232279a6e8022004d0a5c68dd487f2c164cae42f388d4d56a296f2b0ba5ac2ac3adfa791f74f4a012103abfdd4016c0428cb17602de23d232de62ccf00b24eb60611387c3ca03392dae6",
        "asm": "304402202b3175188f9bb57be5626796fc2849a1a3f7782ff1531daf98bd81232279a6e8022004d0a5c68dd487f2c164cae42f388d4d56a296f2b0ba5ac2ac3adfa791f74f4a[ALL] 03abfdd4016c0428cb17602de23d232de62ccf00b24eb60611387c3ca03392dae6"
      },
      "sequence": 4294967295
    }
  ],
  "outputs": [
    {
      "value": "100000000",
      "address": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
      "addressHex": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
      "scriptPubKey": {
        "type": "evm_call",
        "hex": "5403f04902012844e8a56cc10000000000000000000000002ce95cf91116de7557f37a2b9ebcfdc7fd839bdb000000000000000000000000000000000000000000000000000000006b2980c0141a8a6ed1173d3fef4ac662344f07f95e290f4fa6c2",
        "asm": "4 150000 40 e8a56cc10000000000000000000000002ce95cf91116de7557f37a2b9ebcfdc7fd839bdb000000000000000000000000000000000000000000000000000000006b2980c0 1a8a6ed1173d3fef4ac662344f07f95e290f4fa6 OP_CALL"
      },
      "spentTxId": "ffb3a5164df3447067456f4d30320a14e04c0e895f3877e7bef39b09a67ffd3e",
      "spentIndex": 0,
      "receipt": {
        "sender": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
        "gasUsed": 91198,
        "contractAddress": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
        "contractAddressHex": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
        "excepted": "None",
        "exceptedMessage": "",
        "logs": [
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
    },
    {
      "value": "10000000",
      "address": "tGN8haqTDFQ86QaXbe2NvEiv439gaZA7vS",
      "scriptPubKey": {
        "type": "pubkeyhash",
        "hex": "76a914678d1e25df29395be6be60bab019195dd6297a5488ac",
        "asm": "OP_DUP OP_HASH160 678d1e25df29395be6be60bab019195dd6297a54 OP_EQUALVERIFY OP_CHECKSIG"
      },
      "spentTxId": "f03c7de3bc10de371bc4485c5d56e356affc39a70431088abcf342ba737587f6",
      "spentIndex": 0
    },
    {
      "value": "133775600",
      "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "scriptPubKey": {
        "type": "pubkeyhash",
        "hex": "76a914742dc80fe76f65ae71d9e38b5448e845c1044c2388ac",
        "asm": "OP_DUP OP_HASH160 742dc80fe76f65ae71d9e38b5448e845c1044c23 OP_EQUALVERIFY OP_CHECKSIG"
      },
      "spentTxId": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
      "spentIndex": 0
    }
  ],
  "isCoinbase": false,
  "isCoinstake": false,
  "blockHeight": 33893,
  "confirmations": 31268,
  "timestamp": 1797277335,
  "inputValue": "249909200",
  "outputValue": "243775600",
  "refundValue": "2352080",
  "fees": "3781520",
  "size": 332,
  "weight": 1328,
  "contractSpends": [
    {
      "inputs": [
        {
          "address": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
          "addressHex": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
          "value": "100000000"
        }
      ],
      "outputs": [
        {
          "address": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
          "addressHex": "1a8a6ed1173d3fef4ac662344f07f95e290f4fa6",
          "value": "100000000"
        }
      ]
    }
  ]
}
```

**Request #3**
```
GET /tx/a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9
```

**Response #3**
```json
{
  "id": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
  "hash": "a6d3f02bc3069a7db97d49df74b60aefd3bd428f20ffde70e0fc0017a323d2d9",
  "version": 2,
  "lockTime": 0,
  "blockHash": "fb02fa19a6cd9b5c4dbfc39be56b8175237c3fa5e7cbccc31744da7ba8577e7d",
  "inputs": [
    {
      "prevTxId": "027089698dce52f8133c9a4df31cd3fc90054778dd92e651d14ededf166a9f0d",
      "outputIndex": 2,
      "value": "133775600",
      "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "scriptSig": {
        "type": "pubkeyhash",
        "hex": "483045022100a91ce0ee31969119b7b4ceb2c62eebad394eb5f3af5e04b1e0b8012c0c3bed4b02204164fb378974d923fdb5e58771efe33de410236aa385b43fb8979b82a859a165012103abfdd4016c0428cb17602de23d232de62ccf00b24eb60611387c3ca03392dae6",
        "asm": "3045022100a91ce0ee31969119b7b4ceb2c62eebad394eb5f3af5e04b1e0b8012c0c3bed4b02204164fb378974d923fdb5e58771efe33de410236aa385b43fb8979b82a859a165[ALL] 03abfdd4016c0428cb17602de23d232de62ccf00b24eb60611387c3ca03392dae6"
      },
      "sequence": 4294967295
    }
  ],
  "outputs": [
    {
      "value": "0",
      "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "scriptPubKey": {
        "type": "evm_call",
        "hex": "54035e4e01012844a9059cbb000000000000000000000000ca28ac9c3e17a1fc74d2b0601b3fd12a727aa1b0000000000000000000000000000000000000000000000000000000004a817c801460484f3f37345afd33b9e5a3319faf2127f7ae5dc2",
        "asm": "4 85598 40 a9059cbb000000000000000000000000ca28ac9c3e17a1fc74d2b0601b3fd12a727aa1b0000000000000000000000000000000000000000000000000000000004a817c80 60484f3f37345afd33b9e5a3319faf2127f7ae5d OP_CALL"
      },
      "receipt": {
        "sender": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
        "gasUsed": 51666,
        "contractAddress": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
        "contractAddressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
        "excepted": "None",
        "exceptedMessage": "",
        "logs": [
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
    },
    {
      "value": "130231680",
      "address": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "scriptPubKey": {
        "type": "pubkeyhash",
        "hex": "76a914742dc80fe76f65ae71d9e38b5448e845c1044c2388ac",
        "asm": "OP_DUP OP_HASH160 742dc80fe76f65ae71d9e38b5448e845c1044c23 OP_EQUALVERIFY OP_CHECKSIG"
      }
    }
  ],
  "isCoinbase": false,
  "isCoinstake": false,
  "blockHeight": 33896,
  "confirmations": 31265,
  "timestamp": 1797277560,
  "inputValue": "133775600",
  "outputValue": "130231680",
  "refundValue": "1357280",
  "fees": "2186640",
  "size": 299,
  "weight": 1196,
  "wrc20TokenTransfers": [
    {
      "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "name": "E2E Token",
      "symbol": "E2E",
      "decimals": 8,
      "from": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "to": "tRMXGdyFwosWtS1JL1KsJ9swFvBRU7gcRo",
      "value": "1250000000"
    }
  ]
}
```


## Raw Transaction

**Request URL**
```
GET /raw-tx/:id
```

**Request**
```
GET /raw-tx/84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7
```

**Response**
```
02000000016e3ef22f3590931ddc86e6de925a45309f1961b6e7581c91beefd122cd0ff86b000000006a47304402207130812b67a382a8282a740e95ae176ab6839b4393d653a0313c7e167d22f1b102203972944d536fbde5c3d5c0605469bb559323e5f4425da5519df403e11ce8b780012103abfdd4016c0428cb17602de23d232de62ccf00b24eb60611387c3ca03392dae6ffffffff0280f0fa02000000001976a9147dcd4872219a4e3dc905878687ad093cac8991fd88acd04fe50e000000001976a914742dc80fe76f65ae71d9e38b5448e845c1044c2388ac00000000
```


## Send Raw Transaction

**Request URL**
```
POST /tx/send
```

**Request Parameters**
| Name | Type | Description |
| - | - | - |
| `rawtx` | String | Raw Transaction Hex String |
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
              <code>rawtx</code>
            </td>
            <td>
              String
            </td>
            <td>Raw Transaction Hex String</td>
        </tr>
    </tbody>
</table>

**Request**
```
POST /tx/send
```

**Request Body**
```
rawtx=02000000016e3ef22f3590931ddc86e6de925a45309f1961b6e7581c91beefd122cd0ff86b000000006a47304402207130812b67a382a8282a740e95ae176ab6839b4393d653a0313c7e167d22f1b102203972944d536fbde5c3d5c0605469bb559323e5f4425da5519df403e11ce8b780012103abfdd4016c0428cb17602de23d232de62ccf00b24eb60611387c3ca03392dae6ffffffff0280f0fa02000000001976a9147dcd4872219a4e3dc905878687ad093cac8991fd88acd04fe50e000000001976a914742dc80fe76f65ae71d9e38b5448e845c1044c2388ac00000000
```

**Response**
```json
{
  "status": 0,
  "id": "84fb61fc038c1cb6ab2fa7cd35617b5483309eb8ba38b12a2fbd2fafb07903e7"
}
/// or
{
  "status": 1,
  "message": "{error message}"
}
```
