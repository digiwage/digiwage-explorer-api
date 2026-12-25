# Block API

- [Block API](#Block-API)
  - [Block Information](#Block-Information)
  - [Blocks of Date](#Blocks-of-Date)
  - [Recent Blocks](#Recent-Blocks)


## Block Information

**Request URL**
```
GET /block/:height
GET /block/:hash
```

**Request**
```
GET /block/3597000
GET /block/e6166facb4570970849599898f8910f8e8b8a7984551e8ed90184d58e920f5b5
```

**Response**
```json
{
  "hash": "e6166facb4570970849599898f8910f8e8b8a7984551e8ed90184d58e920f5b5",
  "height": 3597000,
  "version": 6,
  "prevHash": "61f3d4db6d0651f6e59c4dadbe4db36daebae9cc86ddac10f328e746089ab7b0",
  "nextHash": "023bdfea4bd52ced182d140d0f98763c251a65627d3509c13f8d1ba7b38d751f",
  "merkleRoot": "15e36e037e6d15628e0ae08ed33d6b36caa91d94211509ecbac63a2666b8b3f5",
  "timestamp": 1798203855,
  "bits": "1b0be33a",
  "nonce": 0,
  "hashStateRoot": "9514771014c9ae803d8cea2731b2063e83de44802b40dce2d06acd02d0ff65e9",
  "hashUTXORoot": "21b463e3b52f6201c0ad6c991be0485b6ef8c092e64583ffa655cc1b171fe856",
  "prevOutStakeHash": "271142305834de03f2d94c4a31aca6259a4ba0633753b83db81a86bee4e0bcba",
  "prevOutStakeN": 2,
  "signature": "3044022007981108c58af248fdefa7405a617357bc3f24dad35e3fdab49f11ccd9042eae0220237fbee43e1913b352dd93ab8cf7bd11dad2cf8256a001ee11d0ea567e820df4",
  "chainwork": "00000000000000000000000000000000000000000000001dc25b1ef2493d2438",
  "flags": "proof-of-stake",
  "interval": 150,
  "size": 620,
  "weight": 2372,
  "transactions": [
    "69ce24298728fa869cd43862a0639e28147fe8e2da52314373974ac2da6b1277",
    "f4f0ff380e038544b442a957f60e5a3fb0b6c088ade5979c84bf073fddd6a3a5"
  ],
  "miner": "DRSGC8D5jU1wtvoiasKLiU1fZUXcLezzCY",
  "difficulty": 5512.885634849936,
  "reward": "750000000",
  "fees": "0",
  "minted": "750000000",
  "gasUsed": 0,
  "stakeWeight": "91253000000",
  "confirmations": 623
}
```


## Blocks of Date

**Request URL**
```
GET /blocks
```
**Request Params**
<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Type</th>
            <th>Default</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td>
              <code>date</code>
            </td>
            <td>
              <code>ISO 8601 Date String (optional)</code>
            </td>
            <td>Today</td>
        </tr>
    </tbody>
</table>

**Request**
```
GET /blocks?date=2026-12-25
```

**Response**
```json
[
  {
    "hash": "db56d660fff38de08af858e8fe2c512dc103e1ed9d7dee9f5f2eaeb0d8fe30da",
    "height": 3597622,
    "timestamp": 1798241625,
    "interval": 15,
    "size": 620,
    "transactionCount": 2,
    "miner": "D5vXNr5peP9HYgnuN7BU3iFxbC5Vci13DP",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "19461875000"
  },
  {
    "hash": "1dc5228de00902cd32d92b76e7248a450a1a405bcce0b6b9c794da2ce25c32f0",
    "height": 3597621,
    "timestamp": 1798241610,
    "interval": 15,
    "size": 620,
    "transactionCount": 2,
    "miner": "DTAYgpJ8pShd9KU6VEteXQJwbNc4CtDv3j",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "25005208334"
  },
  {
    "hash": "b6d5d685cd5f29f0ebf8de70270dd209ad9f245634b670cb629f905d7c056c20",
    "height": 3597620,
    "timestamp": 1798241595,
    "interval": 60,
    "size": 576,
    "transactionCount": 2,
    "miner": "DJiubczPDatDPiPjM3DeR5TjVYKQw44ntA",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "12883625000"
  },
  {
    "hash": "0c832395a1ee327a9040c1ea188195b9127841cc8e32de59df1af929c3777aa6",
    "height": 3597619,
    "timestamp": 1798241535,
    "interval": 30,
    "size": 620,
    "transactionCount": 2,
    "miner": "DRSGC8D5jU1wtvoiasKLiU1fZUXcLezzCY",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "47947000000"
  },
  {
    "hash": "c6846435f8dddb10df8b555028ab58d9c0684eea812b648ff01ac94f8781f988",
    "height": 3597618,
    "timestamp": 1798241505,
    "interval": 45,
    "size": 620,
    "transactionCount": 2,
    "miner": "DRSGC8D5jU1wtvoiasKLiU1fZUXcLezzCY",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "45438000000"
  }
]
```


## Recent Blocks

**Request URL**
```
GET /recent-blocks
```
**Request Params**
<table>
    <thead>
        <tr>
            <th>Name</th>
            <th>Type</th>
            <th>Default</th>
            <th>Description</th>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td>
              <code>count</code>
            </td>
            <td>
              <code>Number (optional)</code>
            </td>
            <td>10</td>
            <td>Number of Recent Blocks</td>
        </tr>
    </tbody>
</table>

**Request**
```
GET /recent-blocks?count=5
```

**Response**
```json
[
  {
    "hash": "db56d660fff38de08af858e8fe2c512dc103e1ed9d7dee9f5f2eaeb0d8fe30da",
    "height": 3597622,
    "timestamp": 1798241625,
    "interval": 15,
    "size": 620,
    "transactionCount": 2,
    "miner": "D5vXNr5peP9HYgnuN7BU3iFxbC5Vci13DP",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "19461875000"
  },
  {
    "hash": "1dc5228de00902cd32d92b76e7248a450a1a405bcce0b6b9c794da2ce25c32f0",
    "height": 3597621,
    "timestamp": 1798241610,
    "interval": 15,
    "size": 620,
    "transactionCount": 2,
    "miner": "DTAYgpJ8pShd9KU6VEteXQJwbNc4CtDv3j",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "25005208334"
  },
  {
    "hash": "b6d5d685cd5f29f0ebf8de70270dd209ad9f245634b670cb629f905d7c056c20",
    "height": 3597620,
    "timestamp": 1798241595,
    "interval": 60,
    "size": 576,
    "transactionCount": 2,
    "miner": "DJiubczPDatDPiPjM3DeR5TjVYKQw44ntA",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "12883625000"
  },
  {
    "hash": "0c832395a1ee327a9040c1ea188195b9127841cc8e32de59df1af929c3777aa6",
    "height": 3597619,
    "timestamp": 1798241535,
    "interval": 30,
    "size": 620,
    "transactionCount": 2,
    "miner": "DRSGC8D5jU1wtvoiasKLiU1fZUXcLezzCY",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "47947000000"
  },
  {
    "hash": "c6846435f8dddb10df8b555028ab58d9c0684eea812b648ff01ac94f8781f988",
    "height": 3597618,
    "timestamp": 1798241505,
    "interval": 45,
    "size": 620,
    "transactionCount": 2,
    "miner": "DRSGC8D5jU1wtvoiasKLiU1fZUXcLezzCY",
    "reward": "750000000",
    "fees": "0",
    "minted": "750000000",
    "gasUsed": 0,
    "stakeWeight": "45438000000"
  }
]
```
