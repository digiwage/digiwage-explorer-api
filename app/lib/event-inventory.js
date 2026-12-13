'use strict'
// Derived from canonical event shapes only. Never treat this as contract state.
const ZERO='0'.repeat(40),MAX=1n<<256n
const hex=(s,n)=>typeof s==='string'&&s.length===n&&/^[0-9a-f]+$/.test(s)
function derive(rows,kind){
 const state=new Map(),fail=reason=>({status:reason,rows:[]})
 if(!['fungible','nft'].includes(kind)||rows.length>20000)return fail('EVENT_BUDGET_EXCEEDED')
 for(const row of rows){
  const {actor:a,recipient:b,value:v}=row
  if(!hex(a,40)||!hex(b,40)||!hex(v,64))return fail('INVALID_EVENT_ENCODING')
  const n=BigInt('0x'+v)
  if(kind==='fungible'){
   if(a===ZERO&&b===ZERO)return fail('INCONSISTENT_EVENT_HISTORY')
   if(a!==ZERO){const old=state.get(a)||0n;if(old<n)return fail('INCONSISTENT_EVENT_HISTORY');state.set(a,old-n)}
   if(b!==ZERO){const next=(state.get(b)||0n)+n;if(next>=MAX)return fail('INCONSISTENT_EVENT_HISTORY');state.set(b,next)}
  }else{
   const id=n.toString(),old=state.get(id)
   if(a===ZERO){if(old!==undefined||b===ZERO)return fail('INCONSISTENT_EVENT_HISTORY')}
   else if(old!==a)return fail('INCONSISTENT_EVENT_HISTORY')
   if(b===ZERO)state.delete(id);else state.set(id,b)
  }
 }
 const entries=kind==='fungible'?[...state].filter(([,v])=>v>0n).sort((a, b) => {
    if (a[1] === b[1]) return a[0].localeCompare(b[0])
    return a[1] > b[1] ? -1 : 1
  }).map(([account,balance])=>({account,balance:balance.toString()})):[...state].sort((a,b)=>BigInt(a[0])<BigInt(b[0])?-1:1).map(([tokenId,owner])=>({tokenId,owner}))
 return {status:'EVENT_DERIVED_NOT_GETTER_VERIFIED',rows:entries}
}
module.exports={derive}
