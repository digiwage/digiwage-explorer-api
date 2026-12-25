# WRC20 API

- [WRC20 API](#WRC20-API)
  - [WRC20 list](#WRC20-list)
  - [WRC20 Transaction list](#WRC20-Transaction-list)


## WRC20 list
List all wrc20 tokens order by transfer transactions count.

**Request URL**
```
GET /wrc20
```

**Request Parameter**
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
    </tbody>
</table>

**Request**
```
GET /wrc20?limit=3&offset=0
```

**Response**
```json
{
  "totalCount": 10,
  "tokens": [
    {
      "address": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "addressHex": "60484f3f37345afd33b9e5a3319faf2127f7ae5d",
      "name": "E2E Token",
      "symbol": "E2E",
      "decimals": 8,
      "totalSupply": "100000000000000",
      "version": null,
      "holders": 8,
      "transactions": 8
    },
    {
      "address": "3a3107d6b56eda6c294afc365f437e7722c31719",
      "addressHex": "3a3107d6b56eda6c294afc365f437e7722c31719",
      "name": "Burn Void V5 Regression",
      "symbol": "BVV5",
      "decimals": 8,
      "totalSupply": "99800000000",
      "version": null,
      "holders": 1,
      "transactions": 3
    },
    {
      "address": "a468ab633c96ad09516b20edb1010a6890735c4c",
      "addressHex": "a468ab633c96ad09516b20edb1010a6890735c4c",
      "name": "Burn Boolean V5 Regression",
      "symbol": "BBV5",
      "decimals": 8,
      "totalSupply": "99800000000",
      "version": null,
      "holders": 1,
      "transactions": 3
    }
  ]
}
```


## WRC20 Transaction list

**Request URL**
```
GET /wrc20/:token/txs
```

**Request Parameter**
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
GET /wrc20/60484f3f37345afd33b9e5a3319faf2127f7ae5d/txs?limit=5&offset=0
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
      "from": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "to": "tRMXGdyFwosWtS1JL1KsJ9swFvBRU7gcRo",
      "value": "1250000000"
    },
    {
      "transactionId": "2ae9941e6eed9165a37a18c1146f5cace815f59b2ed2776d167169f8c3985178",
      "outputIndex": 0,
      "blockHeight": 33891,
      "blockHash": "f3a847587dee3c0740dd95c49a44e3cd30e448abff96dad02662ffc57050ea69",
      "timestamp": 1797277240,
      "from": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
      "to": "tHWuGzpGNwhXxZYvNH3B3fx7WJfkcgLY6s",
      "value": "100000000000"
    },
    {
      "transactionId": "20643cca1a1be27cef05b79f18677b4d2a17194d7b57f2505d40252469c6226d",
      "outputIndex": 0,
      "blockHeight": 33855,
      "blockHash": "1bf9f6015f5fa89e250b4567619b6e3cf0620e0b13cff0c960540dea04ccea48",
      "timestamp": 1797275995,
      "from": "tRMSfZwg8fhmPcKGMao5ngtvhJKzigfJDt",
      "to": "tKm8GApV8rrnVpAKtm7CBJCauMhvAD4PAd",
      "value": "1250000000"
    },
    {
      "transactionId": "3ef98495d0eb1e3e08e3dcb45a1dcbf87af8061f60db35b6c0de872e5f335be5",
      "outputIndex": 0,
      "blockHeight": 33850,
      "blockHash": "f7172b8daf5aa6739b4cb6ed510b384df5301cefdb1c4ecaa53b499175e02aa1",
      "timestamp": 1797275810,
      "from": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
      "to": "tRMSfZwg8fhmPcKGMao5ngtvhJKzigfJDt",
      "value": "100000000000"
    },
    {
      "transactionId": "f42f086fab2bceece767bb754b050a3f837cff174a3d1725aa7342113c5ddd4a",
      "outputIndex": 0,
      "blockHeight": 33843,
      "blockHash": "f36e4a1e07f01cb10532ee165956dbe9edcf45e27e938828eb978191bc65ebd0",
      "timestamp": 1797275600,
      "from": "tJPnS5jsE2kp7Vvqp89bL5eUsZukZE4Ej5",
      "to": "tJKm2y9eXCDNPdfNPg8NkomF1krrWesCWE",
      "value": "100000000000"
    }
  ]
}
```
