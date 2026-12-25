# Blockchain API

- [Blockchain API](#Blockchain-API)
  - [Blockchain Information](#Blockchain-Information)
  - [Supply](#Supply)
  - [Total Max Supply](#Total-Max-Supply)


## Blockchain Information

**Request**
```
GET /info
```

**Response**
```json
{
  "height": 3597622,
  "supply": 78137625,
  "netStakeWeight": 801569089545547,
  "feeRate": 0.004,
  "dgpInfo": {
    "maxBlockSize": 2000000,
    "minGasPrice": 40,
    "blockGasLimit": 40000000
  }
}
```


## Supply

**Request**
```
GET /supply
```

**Response**
```json
78137625
```


## Total Max Supply

**Request**
```
GET /total-max-supply
```

**Response**
```json
120000000
```
