'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const aggregate = require('../app/lib/canonical-aggregate')
const middleware = require('../app/middleware/ratelimit')
const H = 'a'.repeat(64)
const H2 = 'b'.repeat(64)
const seed = () => ({status:'PASS_AGGREGATE_SHADOW_EQUIVALENCE', candidate_sha256:'0d4e8b7466cf6671f32e08f798f89dcb634ef4aaf32029148fb781d4e7895942',snapshot:{height:5002,hash:H,from:1,headers:5003,blocks:5003,confirmed_transaction_rows:9000,miners:[['1',5002]],intervals:[['60',1]]}})
function fixture(t, raw=seed()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'dwe-test-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'seed.json')
  if(raw) fs.writeFileSync(file,JSON.stringify(raw))
  return file
}
function app(file,chain='digiwage',setting=undefined) {
  return {config:{blockchain:{chain},canonicalAggregateSeedFile:file,canonicalAggregate:setting},logger:{warn(){},info(){}}}
}
function context(a, opts={}) {
  let calls=0
  const height=opts.height ?? 5002
  const hash=height===5002?H:H2
  const model={QueryTypes:{SELECT:'SELECT'},async transaction(o,fn){assert.equal(o.readOnly,true);return fn({})},async query(sql, {replacements}) {
    calls++
    if(sql.includes('FROM tip')) return ['block','transaction','contract','header'].map(service=>({service,height:opts.badTip && service==='contract'?height-1:height,hash}))
    if(sql.includes('MAX(height)')) return [{h:height}]
    if(sql.includes('h.hash')) return [{hash:replacements[0]===5002?(opts.badAnchor?H2:H):H2}]
    if(sql.includes('FROM header WHERE')) return [{n:1}]
    if(sql.includes('FROM block WHERE') && !sql.includes('GROUP BY')) return [{n:1}]
    if(sql.includes('GROUP BY miner_id')) return [{k:'2',n:1}]
    if(sql.includes('GROUP BY k')) return [{k:'-5',n:1}]
    if(sql.includes('FROM `transaction`')) return [{n:2}]
    if(sql.includes('FROM address a')) return [{id:'1',address:'example',balance:'123'}]
    throw Error('Unexpected SQL '+sql)
  }}
  return {app:a,model,state:{},calls:()=>calls}
}
test('seedless public mainnet returns fallback without database access',async t=>{
 const ctx=context(app(fixture(t,null)))
 assert.equal(await aggregate.headerCount(ctx,5002),null)
 assert.equal(await aggregate.txCount(ctx),null)
 assert.equal(await aggregate.minerPage(ctx,1,0,1),null)
 assert.equal(await aggregate.intervalRows(ctx,5002,true),null)
 assert.equal(ctx.calls(),0)
})
test('testnet and explicit disable ignore mounted mainnet seed',async t=>{
 const file=fixture(t)
 for(const a of [app(file,'dwtestnet'),app(file,'digiwage',false)]) {
  const ctx=context(a);assert.equal(await aggregate.headerCount(ctx,5002),null);assert.equal(ctx.calls(),0)
 }
})
test('explicit enable with missing seed fails closed',async t=>{
 const ctx=context(app(fixture(t,null),'digiwage',true))
 await assert.rejects(aggregate.headerCount(ctx,5002),{code:'ENOENT'})
})
test('invalid present seed fails closed',async t=>{
 const raw=seed();raw.snapshot.headers=0
 const ctx=context(app(fixture(t,raw),'digiwage',true))
 await assert.rejects(aggregate.headerCount(ctx,5002),{code:'ERR_ASSERTION'})
})
test('seed anchor validated; header, transaction, miner and interval results',async t=>{
 const ctx=context(app(fixture(t),'digiwage',true))
 assert.equal(await aggregate.headerCount(ctx,5002),5003)
 assert.equal(await aggregate.txCount(ctx),9002)
 assert.deepEqual(await aggregate.minerPage(ctx,1,0,1),{totalCount:1,list:[{address:'example',blocks:5002,balance:123n}]})
 assert.deepEqual(await aggregate.intervalRows(ctx,5002),[{interval:60,count:1,percentage:1}])
})
test('bounded extension includes signed intervals and preserves counts',async t=>{
 const ctx=context(app(fixture(t),'digiwage',true),{height:5003})
 assert.equal(await aggregate.headerCount(ctx,5003),5004)
 assert.deepEqual(await aggregate.intervalRows(ctx,5003),[{interval:-5,count:1,percentage:0.5},{interval:60,count:1,percentage:0.5}])
})
test('inconsistent indexed tips fail closed',async t=>{
 const ctx=context(app(fixture(t),'digiwage',true),{badTip:true})
 await assert.rejects(aggregate.headerCount(ctx,5002),{code:'ERR_ASSERTION'})
})
test('oversized gap returns exact-query fallback without rebuilding',async t=>{
 const ctx=context(app(fixture(t),'digiwage',true),{height:7051})
 assert.equal(await aggregate.headerCount(ctx,7051),null)
 assert.equal(ctx.calls(),3)
})
function request(){return {app:{logger:{warn(){}}},set(k,v){this[k]=v}}}
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
test('admission queue transfers slot, rejects overflow, and releases on failure',async()=>{
 const m=middleware({maxActive:1,maxQueued:1,waitMs:1000})
 const hold=deferred(), order=[]
 const a=m(request(),async()=>{order.push('a');await hold.promise})
 const b=m(request(),async()=>{order.push('b')})
 const c=request();await m(c,()=>assert.fail('overflow entered'))
 assert.equal(c.status,503);assert.equal(c['Retry-After'],'2');assert.equal(c['Cache-Control'],'no-store')
 hold.resolve();await Promise.all([a,b]);assert.deepEqual(order,['a','b'])
 await assert.rejects(m(request(),async()=>{throw Error('failure')}),/failure/)
 await m(request(),async()=>{order.push('c')});assert.equal(order.at(-1),'c')
})
test('admission timeout removes queued request',async()=>{
 const m=middleware({maxActive:1,maxQueued:1,waitMs:10})
 const hold=deferred();const a=m(request(),()=>hold.promise)
 const b=request();await m(b,()=>assert.fail('expired entered'));assert.equal(b.status,503)
 hold.resolve();await a;await m(request(),async()=>{})
})
test('maintenance lane coalesces duplicate tasks and continues after failure',async()=>{
 const source=fs.readFileSync(path.join(__dirname,'../app.js'),'utf8')
 const start=source.indexOf('  const maintenancePending = new Set()'),end=source.indexOf("  background('update-richlist'",start)
 assert.ok(start>=0&&end>start)
 const handlers={},errors=[],order=[],hold=deferred()
 const ctx=vm.createContext({app:{messenger:{on:(n,fn)=>{handlers[n]=fn}},logger:{error:(...args)=>errors.push(args)}},order,hold})
 vm.runInContext(source.slice(start,end)+`background('a',async()=>{order.push('a');await hold.promise;throw Error('test')});background('b',async()=>{order.push('b')})`,ctx)
 handlers.a();handlers.a();handlers.b();await Promise.resolve();assert.deepEqual(order,['a'])
 hold.resolve();await vm.runInContext('maintenanceTail',ctx);assert.deepEqual(order,['a','b']);assert.equal(errors.length,1)
 handlers.b();await vm.runInContext('maintenanceTail',ctx);assert.deepEqual(order,['a','b','b'])
})

function loadService(relative) {
 const filename=path.join(__dirname,'..',relative)
 const mod={exports:{}}
 const code=fs.readFileSync(filename,'utf8')
 const context={module:mod,exports:mod.exports,require:name=>name==='egg'?{Service:class{}}:name==='../lib/canonical-aggregate'?aggregate:require(name),Buffer,AbortSignal}
 vm.runInNewContext(code,context,{filename})
 return mod.exports
}
test('raw block routing retains indexed serializer unless explicitly enabled',async()=>{
 const Block=loadService('app/service/block.js')
 const s=new Block();s.app={config:{}}
 s.getIndexedRawBlock=async arg=>`indexed:${arg}`
 s.getCoreRawBlock=async arg=>`core:${arg}`
 assert.equal(await s.getRawBlock(7),'indexed:7')
 s.app.config.rawBlockFromCore=true
 assert.equal(await s.getRawBlock(7),'core:7')
})
test('statistics single flight shares only non-transactional requests and clears failure',async()=>{
 const Statistics=loadService('app/service/statistics.js')
 const a=new Statistics(),b=new Statistics();a.app=b.app={};a.ctx={state:{}};b.ctx={state:{}}
 const hold=deferred();let calls=0
 const p=a.singleFlight('days',()=>{calls++;return hold.promise})
 const q=b.singleFlight('days',()=>{calls++;return 2})
 assert.equal(p,q)
 b.ctx.state.transaction={};assert.equal(await b.singleFlight('days',()=>{calls++;return 3}),3)
 hold.resolve(1);assert.equal(await p,1);assert.equal(calls,2)
 await assert.rejects(a.singleFlight('days',()=>{throw Error('test')}),/test/)
 assert.equal(await a.singleFlight('days',()=>4),4)
})
