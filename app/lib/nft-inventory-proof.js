'use strict'
const E=require('./token-evidence')
const assert=require('node:assert/strict')
// The privileged evaluator response is authenticated by the existing writer at
// ingestion. Here verify persisted digests, identity, roots and proof shape.
function readProof(row,t,contract){
 if(!row)return null
 try{
  assert(Buffer.isBuffer(row.request)&&Buffer.isBuffer(row.response)&&row.request.length<=16777216&&row.response.length<=16777216)
  assert(E.sha(row.request)===row.requestDigest&&E.sha(row.response)===row.responseDigest)
  const req=JSON.parse(row.request),res=JSON.parse(row.response)
  assert(req.genesis===E.GENESIS&&res.genesis===E.GENESIS&&req.network==='test'&&res.network==='test'&&res.status==='VERIFIED')
  assert(req.ordinal===res.ordinal&&String(req.ordinal)===String(row.ordinal)&&res.request_digest===row.requestDigest)
  assert(req.projection.height===t.height&&req.projection.hash===t.hash&&res.projection.height===t.height&&res.projection.hash===t.hash)
  assert.deepEqual(req.roots,[row.stateRoot,row.utxoRoot]);assert.deepEqual(res.roots,req.roots)
  assert(req.projection.contracts[contract]?.code===row.code)
  const matches=res.nft_proofs?.filter(p=>p.address===contract)||[];if(matches.length!==1)return null
  const p=matches[0];assert(p.code===row.code&&p.interface==='ERC721'&&typeof p.enumerable==='boolean'&&Number.isSafeInteger(p.discoveredIds)&&p.discoveredIds>=0)
  assert(['EVENT_DISCOVERED_ONLY','PARTIAL_DISCOVERY_BUDGET','GETTER_ENUMERATED_AT_CHECKPOINT'].includes(p.coverage))
  assert(p.owners&&Object.getPrototypeOf(p.owners)===Object.prototype)
  const entries=Object.entries(p.owners);assert(entries.length<=384)
  for(const [id,owner] of entries){E.word(id);assert(owner===null||E.hex(owner,40)&&owner!=='0'.repeat(40))}
  if(p.totalSupply!==null)E.word(p.totalSupply)
  let enumerated=false
  if(p.coverage==='GETTER_ENUMERATED_AT_CHECKPOINT'){
   const ids=p.enumeratedIds;assert(p.enumerable&&Array.isArray(ids)&&ids.length<=128&&new Set(ids).size===ids.length&&String(ids.length)===p.totalSupply)
   for(const id of ids){E.word(id);assert(E.hex(p.owners[id],40)&&p.owners[id]!=='0'.repeat(40))}
   // Only the explicitly enumerated IDs are the inventory, not extra sampled IDs.
   enumerated=true
   return {coverage:p.coverage,enumerated,totalSupply:p.totalSupply,rows:ids.map(tokenId=>({tokenId,owner:p.owners[tokenId]}))}
  }
  return {coverage:p.coverage,enumerated,totalSupply:p.totalSupply,rows:entries.filter(([,owner])=>owner!==null).map(([tokenId,owner])=>({tokenId,owner}))}
 }catch(e){if(e.code==='ERR_ASSERTION'||e instanceof SyntaxError||e instanceof TypeError)return null;throw e}
}
module.exports={readProof}
