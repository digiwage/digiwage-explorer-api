'use strict';
// Shadow candidate only. query(sql, params) returns rows within one read-only snapshot.
const assert = require('node:assert/strict');
function integer(v) { const n=Number(v); assert(v!==null && v!==undefined && /^-?\d+$/.test(String(v)) && Number.isSafeInteger(n)); return n; }
function count(v) {const n=integer(v); assert(n>=0); return n;}
function hash(v){assert(typeof v==='string' && /^[0-9a-f]{64}$/.test(v));return v;}
function key(v){assert(typeof v==='string' && /^\d+$/.test(v));return v;}
function rowsMap(rows,kind){const out=new Map();for(const r of rows){const k=kind==='miner'?key(r.k):String(integer(r.k));assert(!out.has(k));out.set(k,count(r.n));}return out;}
function total(m){return count([...m.values()].reduce((a,b)=>a+b,0));}
function add(a,b){const m=new Map(a);for(const [k,v] of b)m.set(k,count((m.get(k)||0)+v));return m;}
function compareIntegerKeys(a, b) {
  if (BigInt(a) < BigInt(b)) return -1
  if (BigInt(a) > BigInt(b)) return 1
  return 0
}
function normal(m) {
  return [...m].sort(([a], [b]) => compareIntegerKeys(a, b))
}
function same(a,b){assert.deepEqual(normal(a),normal(b));}
async function anchor(q,h){const r=await q('SELECT LOWER(HEX(h.hash)) AS hash FROM header h INNER JOIN block b ON b.height=h.height AND b.hash=h.hash WHERE h.height=?',[h]);assert.equal(r.length,1,'missing canonical anchor');return hash(r[0].hash);}
async function range(q,lo,hi,from){if(hi<lo)return {headers:0,blocks:0,tx:0,miners:new Map(),intervals:new Map()};
 const [{n:hn}]=await q('SELECT COUNT(*) AS n FROM header WHERE height BETWEEN ? AND ?',[lo,hi]);
 const [{n:bn}]=await q('SELECT COUNT(*) AS n FROM block WHERE height BETWEEN ? AND ?',[lo,hi]);
 assert.equal(count(hn),hi-lo+1,'header gap');assert.equal(count(bn),hi-lo+1,'block gap');
 const [{n:tx}]=await q('SELECT COUNT(*) AS n FROM `transaction` WHERE block_height BETWEEN ? AND ?',[lo,hi]);
 const mlo=Math.max(lo,from);let miners=new Map();if(mlo<=hi){miners=rowsMap(await q('SELECT CAST(miner_id AS CHAR) AS k,COUNT(*) AS n FROM block WHERE height BETWEEN ? AND ? GROUP BY miner_id',[mlo,hi]),'miner');assert.equal(total(miners),hi-mlo+1,'miner missing');}
 const ilo=Math.max(lo,5002);let intervals=new Map();if(ilo<=hi){intervals=rowsMap(await q('SELECT CAST(h.timestamp AS SIGNED)-CAST(p.timestamp AS SIGNED) AS k,COUNT(*) AS n FROM header h INNER JOIN header p ON p.height=h.height-1 WHERE h.height BETWEEN ? AND ? GROUP BY k',[ilo,hi]),'interval');assert.equal(total(intervals),hi-ilo+1,'interval missing');}
 return {headers:count(hn),blocks:count(bn),tx:count(tx),miners,intervals};}
async function build(q,hi,from){assert(Number.isSafeInteger(hi)&&hi>=0&&Number.isSafeInteger(from)&&from>=0);const a=await anchor(q,hi);return {height:hi,hash:a,from,...await range(q,0,hi,from)};}
async function extend(q,base,hi){assert(hi>=base.height,'rewind requires rebuild');assert.equal(await anchor(q,base.height),base.hash,'anchor changed; rebuild required');assert(hi-base.height<=2048,'tail too large; staged catch-up required');if(hi===base.height)return base;const r=await range(q,base.height+1,hi,base.from);return {height:hi,hash:await anchor(q,hi),from:base.from,headers:count(base.headers+r.headers),blocks:count(base.blocks+r.blocks),tx:count(base.tx+r.tx),miners:add(base.miners,r.miners),intervals:add(base.intervals,r.intervals)};}
async function transactionTotal(q,snapshot){const [{n}]=await q('SELECT COUNT(*) AS n FROM `transaction` WHERE block_height > ? OR block_height IS NULL',[snapshot.height]);return count(snapshot.tx+count(n));}
module.exports={integer,count,hash,key,rowsMap,total,add,normal,same,anchor,range,build,extend,transactionTotal};
'use strict';
// The accepted shadow calculation module is prepended to this file.
const fs = require('node:fs');
const agg = module.exports;
const defaultSeedFile = '/run/dwe/canonical-aggregate-seed.json';
function seedFile(app) { return app.config?.canonicalAggregateSeedFile || defaultSeedFile; }
function enabled(app) {
  const setting = app.config?.canonicalAggregate;
  if (setting === false) return false;
  if (setting === true) return true;
  if (process.env.DWE_PRIVATE_DEPLOYMENT === '1' || app.config?.blockchain?.chain !== 'digiwage') return false;
  // Auto-enable only for the existing public mainnet deployment profile.
  // Once enabled, disappearance of the seed must not silently disable validation.
  if (app.explorerCanonicalAggregate) return true;
  try { fs.statSync(seedFile(app)); return true; }
  catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}
function loadSeed(raw) {
  const v=raw.snapshot;
  assert.equal(raw.status,'PASS_AGGREGATE_SHADOW_EQUIVALENCE');
  assert.equal(raw.candidate_sha256,'0d4e8b7466cf6671f32e08f798f89dcb634ef4aaf32029148fb781d4e7895942');
  const s={height:count(v.height),hash:hash(v.hash),from:count(v.from),headers:count(v.headers),blocks:count(v.blocks),tx:count(v.confirmed_transaction_rows),miners:rowsMap(v.miners.map(([k,n])=>({k,n})),'miner'),intervals:rowsMap(v.intervals.map(([k,n])=>({k,n})),'interval')};
  assert.equal(s.from,1); assert.equal(s.headers,s.height+1); assert.equal(s.blocks,s.headers);assert.equal(total(s.miners),s.height);assert.equal(total(s.intervals),s.height-5001);return s;
}
// Native deployments opt in with a network-bound digest pin. Unconfigured
// deployments (including independent testnet nodes) retain their existing behavior.
function nativeSeed(app) {
  const digest=process.env.DWE_NATIVE_AGGREGATE_SEED_SHA256;
  const genesis=process.env.DWE_NATIVE_AGGREGATE_SEED_GENESIS;
  if(digest===undefined && genesis===undefined)return null;
  assert(/^[a-f0-9]{64}$/.test(digest||'') && /^[a-f0-9]{64}$/.test(genesis||''),'invalid native aggregate seed pins');
  assert.equal(genesis,require('./ordinary-network').genesis(app.chain),'native aggregate seed network mismatch');
  const fd=fs.openSync(seedFile(app),fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW);
  try {
    const st=fs.fstatSync(fd);
    assert(st.isFile()&&st.size>0&&st.size<=8*1024*1024,'invalid native aggregate seed file');
    const bytes=fs.readFileSync(fd);
    assert.equal(bytes.length,st.size,'native aggregate seed size changed');
    assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'),digest,'native aggregate seed digest mismatch');
    return loadSeed(JSON.parse(bytes.toString('utf8')));
  } finally { fs.closeSync(fd); }
}
function state(app) {
  if(!app.explorerCanonicalAggregate) {
    const seed=app.config?.nativeDeployment ? nativeSeed(app) : loadSeed(JSON.parse(fs.readFileSync(seedFile(app),'utf8')));
    app.explorerCanonicalAggregate={seed,current:seed,lastWarning:0};
  }
  return app.explorerCanonicalAggregate;
}
// Never wait on a promise owned by another request/transaction. A cache
// entry is used only after verifying its anchor in the caller's SQL snapshot.
async function inSnapshot(ctx, target, work, rebuild=false) {
  if (!enabled(ctx.app)) return null;
  const db=ctx.model;
  const execute=async transaction=>{
    const q=(text,replacements=[])=>db.query(text.replace(/^SELECT /i,'SELECT /*+ MAX_EXECUTION_TIME(90000) */ '),{type:db.QueryTypes.SELECT,replacements,transaction});
    if(ctx.app.config?.nativeDeployment)assert.equal(await agg.anchor(q,0),require('./ordinary-network').genesis(ctx.app.chain),'canonical genesis mismatch');
    const t=await q("SELECT service,height,LOWER(HEX(hash)) AS hash FROM tip WHERE service IN ('block','transaction','contract','header')");
    const tips=Object.fromEntries(t.map(r=>[r.service,r]));assert.equal(t.length,4);
    const h=count(tips.block.height);for(const k of ['transaction','contract']){assert.equal(count(tips[k].height),h);assert.equal(tips[k].hash,tips.block.hash)}assert(count(tips.header.height)>=h);
    const [{h:bm}]=await q('SELECT MAX(height) AS h FROM block');assert.equal(count(bm),h);
    const hi=target==null?h:count(target);assert(hi<=h,'published tip ahead of durable block');
    const targetHash=await agg.anchor(q,hi);if(hi===h)assert.equal(targetHash,tips.block.hash);
    const st=state(ctx.app);let s=null;
    for(const b of [...new Set([st.current,st.seed])]) {
      if(!b||hi<b.height||hi-b.height>2048)continue;
      try {s=await agg.extend(q,b,hi);break;}catch(e){if(e.code!=='ERR_ASSERTION')throw e;}
    }
    // Only the serial maintenance lane can perform a full rebuild after a
    // deep reorg or excessive gap. Normal HTTP requests fall back to exact SQL.
    if(!s&&rebuild){ctx.app.logger.warn('DWE_AGGREGATE_REBUILD');s=await agg.build(q,hi,1);}
    assert(s,'canonical aggregate unavailable');assert.equal(s.from,1);
    assert.equal(s.hash,targetHash);
    const value=await work(s,q);
    if(!st.current||hi>=st.current.height||rebuild)st.current=s;
    return value;
  };
  try {
    if(ctx.state&&ctx.state.transaction)return await execute(ctx.state.transaction);
    return await db.transaction({isolationLevel:'REPEATABLE READ',readOnly:true},execute);
  }catch(e){
    let st=ctx.app.explorerCanonicalAggregate;
    if(!st||Date.now()-st.lastWarning>60000){if(st)st.lastWarning=Date.now();ctx.app.logger.warn('DWE_AGGREGATE_FALLBACK '+String(e.code||e.name)+' '+String(e.message).slice(0,180));}
    if(e.code==='ERR_ASSERTION'&&e.message==='canonical aggregate unavailable')return null;
    throw e; // never serve fallback data from an invalid/incomplete checkpoint
  }
}
async function tracked(ctx,name,promise){const value=await promise;if(value!=null){const st=state(ctx.app);if(!st.reported)st.reported=new Set();if(!st.reported.has(name)){st.reported.add(name);ctx.app.logger.info('DWE_AGGREGATE_USED '+name);}}return value;}
async function headerCount(ctx,h){return tracked(ctx,'headerCount',inSnapshot(ctx,h,s=>s.headers));}
async function txCount(ctx){return tracked(ctx,'txCount',inSnapshot(ctx,null,(s,q)=>agg.transactionTotal(q,s)));}
function ranked(s,offset,limit){assert(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>=0&&limit<=1000);return [...s.miners].sort(([a,n],[b,m])=>m - n || compareIntegerKeys(a, b)).slice(offset,offset+limit);}
async function minerPage(ctx,from,offset,limit){if(from!==1)return null;return tracked(ctx,'minerPage',inSnapshot(ctx,null,async(s,q)=>{
  const page=ranked(s,offset,limit);if(!page.length)return {totalCount:s.miners.size,list:[]};
  const rows=await q('SELECT CAST(a._id AS CHAR) AS id,a.string AS address,r.balance AS balance FROM address a LEFT JOIN rich_list r ON r.address_id=a._id WHERE a._id IN (?)',[page.map(([id])=>id)]);
  const by=new Map(rows.map(r=>[String(r.id),r]));return {totalCount:s.miners.size,list:page.filter(([id])=>by.has(id)).map(([id,blocks])=>({address:by.get(id).address,blocks,balance:BigInt(by.get(id).balance||0)}))};
}));}
async function intervalRows(ctx,h,rebuild=false){return tracked(ctx,'intervalRows',inSnapshot(ctx,h,s=>{const n=total(s.intervals);return normal(s.intervals).map(([k,v])=>({interval:Number(k),count:v,percentage:n?v/n:0}));},rebuild));}
module.exports={...agg,enabled,loadSeed,inSnapshot,headerCount,txCount,minerPage,intervalRows,ranked};
