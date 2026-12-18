const assert = require('node:assert/strict')
const Module = require('node:module')
const path = require('node:path')
const target = process.argv[2] || path.join(__dirname, '../app/service/balance.js')
const load = Module._load
Module._load = function (name, ...args) {
  if (name === 'egg') return {Service: class {}, Controller: class {}}
  return load.call(this, name, ...args)
}
let Service, AddressService, AddressController
try {
  Service = require(path.resolve(target))
  AddressService = require(path.resolve(process.argv[3] || path.join(__dirname, '../app/service/address.js')))
  AddressController = require(path.resolve(process.argv[4] || path.join(__dirname, '../app/controller/address.js')))
} finally { Module._load = load }
const genesis = '000009f854e700ab62642c7d3e94be65a1d8c112384f5edfb4b2b3fa3fecaef6'
const fork = '7a13972e703bfb62607da96e12793e7e328e6b36c4a9adac86da407d6cf7aa80'
const testGenesis = '000009c2139d4224dcf7e8c8bfd4199a6ab46f29645587d718a19c1bde7e76fc'
const main = [{height:0,hash:genesis},{height:3580000,hash:fork}]
const tip = 3580776
const Op = Object.fromEntries(['in','gt','between','lte','or'].map(k=>[k,Symbol(k)]))
function match(row, where) {
  return Reflect.ownKeys(where).every(k=>{
    const v=where[k], x=row[k]
    if(k===Op.or) return v.some(w=>match(row,w))
    if(v && typeof v==='object') return Reflect.ownKeys(v).every(o=>{
      const a=v[o]
      if(o===Op.in) return a.includes(x)
      if(o===Op.gt) return x>a
      if(o===Op.lte) return x<=a
      if(o===Op.between) return x>=a[0]&&x<=a[1]
      throw Error('Unexpected operator')
    })
    return x===v
  })
}
function fixture(hashes, outputs=[], height=tip, fail=false) {
  const s=new Service(), transaction={}
  let queries=0, aggregates=0
  s.app={Sequelize:{Op},blockchainInfo:{tip:{height}}}
  s.ctx={state:{transaction},model:{
    QueryTypes:{SELECT:'SELECT'},
    async query(sql,opts) {
      queries++
      assert.match(sql,/WHERE height IN \(0, 3580000\)/)
      assert.equal(opts.transaction,transaction)
      if(fail) throw Error('lookup failed')
      return hashes
    },
    TransactionOutput:{async aggregate(col,fn,opts) {
      aggregates++
      assert.equal(col,'value');assert.equal(fn,'SUM');assert.equal(opts.transaction,transaction)
      return outputs.filter(r=>match(r,opts.where)).reduce((a,r)=>a+r.value,0n).toString()
    }}
  }}
  return {s, counts:()=>[queries,aggregates]}
}
const out=(height,isStake,value,extra={})=>({addressId:7,blockHeight:height,isStake,value:BigInt(value),inputHeight:null,...extra})
async function run() {
  let f=fixture(main,[
    out(tip-99,true,11),out(tip-100,true,13),out(tip,true,17),
    out(tip,true,19,{inputHeight:0xffffffff}),out(tip,false,23),
    out(0xffffffff,true,29),out(tip+1,true,31),out(0,true,37),
    out(tip,true,41,{addressId:8}),out(tip-600,false,43)
  ])
  assert.equal(await f.s.getStakingBalance([7]),28n)
  console.log('PASS mainnet generated 100/101 confirmation boundary; excludes pending, future and spent')
  assert.equal(await f.s.getMatureBalance([7]),79n)
  console.log('PASS mature generated plus recent ordinary outputs; P2PKH caller scope preserved')
  assert.deepEqual(f.counts(),[1,2])
  console.log('PASS policy lookup cached per request')
  f=fixture([{height:0,hash:testGenesis}],[out(tip-9,true,2),out(tip-10,true,3),out(tip,false,5)])
  assert.equal(await f.s.getStakingBalance([7]),2n)
  assert.equal(await f.s.getMatureBalance([7]),8n)
  console.log('PASS public testnet generated 10/11 confirmation boundary')
  f=fixture([{height:0,hash:genesis}],[out(tip-499,true,2),out(tip-500,true,3),out(tip,false,5)])
  assert.equal(await f.s.getStakingBalance([7]),2n)
  assert.equal(await f.s.getMatureBalance([7]),3n)
  console.log('PASS shared-genesis unknown chain preserves legacy behavior')
  f=fixture(main)
  assert.equal(await f.s.getStakingBalance([]),0n);assert.equal(await f.s.getMatureBalance([]),0n)
  assert.deepEqual(f.counts(),[0,0])
  console.log('PASS empty scope no SQL')
  f=fixture(main,[],tip,true)
  await assert.rejects(f.s.getStakingBalance([7]),/lookup failed/)
  assert.deepEqual(f.counts(),[1,0])
  console.log('PASS policy lookup failure propagates')
  f=fixture([{height:0,hash:testGenesis}],[out(0,true,1)],0)
  assert.equal(await f.s.getStakingBalance([7]),0n);assert.equal(await f.s.getMatureBalance([7]),0n)
  console.log('PASS genesis tip empty range')
  const a=new AddressService()
  const rows=[out(tip-99,true,11),out(tip-100,true,13),out(tip,false,23),out(0xffffffff,true,29)]
    .map((row,i)=>({...row,outputIndex:i,outputTransaction:{id:Buffer.alloc(32,i)},address:{string:'fixture'},scriptPubKey:Buffer.alloc(1)}))
  a.app={chain:{name:'legacytest'},Sequelize:{Op},blockchainInfo:{tip:{height:tip}}}
  a.ctx={state:{},service:{balance:{getGeneratedOutputMaturity:async()=>100}},model:{Address:{},Transaction:{},TransactionOutput:{findAll:async()=>rows}}}
  let utxos=await a.getUTXO([7])
  assert.deepEqual(utxos.map(x=>x.isImmature),[true,false,false,null])
  console.log('PASS UTXO maturity metadata uses exact boundary and pending unknown')
  a.ctx.service.balance.getGeneratedOutputMaturity=async()=>null
  assert.deepEqual((await a.getUTXO([7])).map(x=>x.isImmature),[null,null,null,null])
  console.log('PASS unknown-network UTXO maturity not asserted')
  for (const [name,maturity] of [['digiwage',100],['dwtestnet2026',10]]) {
    a.app.chain={name}
    a.ctx.service.balance.getGeneratedOutputMaturity=async()=>maturity
    a.ctx.assert=(v,code,msg)=>assert.ok(v,msg)
    a.ctx.model.QueryTypes={SELECT:'SELECT'}
    a.ctx.model.query=async(sql,opts)=>{
      assert.match(sql,/FORCE INDEX \(address\)/)
      assert.deepEqual(opts.replacements,[7])
      return [out(tip-maturity+1,true,11),out(tip-maturity,true,13),out(tip,false,23),out(0xffffffff,true,29)].map((row,i)=>({transactionId:Buffer.alloc(32,i),outputIndex:i,scriptPubKey:Buffer.alloc(1),address:'fixture',value:row.value.toString(),isStake:Number(row.isStake),blockHeight:row.blockHeight}))
    }
    assert.deepEqual((await a.getUTXO([7])).map(x=>x.isImmature),[true,false,false,null])
    console.log('PASS '+name+' indexed UTXO maturity boundary and pending unknown')
  }

  const c=new AddressController()
  c.ctx={state:{address:{addressIds:[7]}},service:{address:{getUTXO:async()=>utxos}}}
  await c.utxo()
  assert.deepEqual(c.ctx.body.map(x=>x.isImmature),[true,false,false,null])
  console.log('PASS API controller serializes additive metadata')
  console.log('PASS 13 MATURITY FIXTURES (MOCK SQL AND ORM)')
}
run().catch(e=>{console.error(e);process.exitCode=1})
