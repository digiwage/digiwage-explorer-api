'use strict'
const assert=require('node:assert/strict')
const {hex}=require('./token-evidence')
const good='EVENT_DERIVED_NOT_GETTER_VERIFIED'
const budget='/*+ MAX_EXECUTION_TIME(2000) */'
const padded=a=>'0'.repeat(24)+a
async function ready(q,t){
 if(process.env.DWE_TOKEN_INVENTORY_LEDGER!=='1'||process.env.DWE_TOKEN_EVENT_LEDGER!=='1')return false
 const [r]=await q(`SELECT i.height,LOWER(HEX(i.block_hash)) hash FROM dwe_token_inventory_cursor i JOIN dwe_journal_cursor j ON j.id=i.id AND j.ordinal=i.ordinal AND j.height=i.height AND j.block_hash=i.block_hash JOIN dwe_token_event_cursor e ON e.id=i.id AND e.ordinal=i.ordinal AND e.height=i.height AND e.block_hash=i.block_hash WHERE i.id=1 AND i.complete=1 AND e.complete=1`)
 return Boolean(r) && Number(r.height)===Number(t.height)&&r.hash===t.hash
}
function decode(row,kind){
 assert(hex(row.item,64)&&hex(row.value,64),'HOLD_INVENTORY_WORD')
 if(kind==='fungible'){assert(/^0{24}[0-9a-f]{40}$/.test(row.item)&&BigInt('0x'+row.value)>0n,'HOLD_INVENTORY_BALANCE');return {account:row.item.slice(24),balance:BigInt('0x'+row.value).toString()}}
 assert(/^0{24}[0-9a-f]{40}$/.test(row.value)&&BigInt('0x'+row.value)>0n,'HOLD_INVENTORY_OWNER');return {tokenId:BigInt('0x'+row.item).toString(),owner:row.value.slice(24)}
}
async function contractInventory(q,t,contract,kind,offset){
 const withheld=status=>({status,rows:[],total:null,hasMore:false})
 if(!await ready(q,t))return withheld('PERSISTENT_EVENT_LEDGER_UNAVAILABLE')
 const k=kind==='fungible'?1:2,args=[k,contract]
 const [bad]=await q('SELECT kind FROM dwe_token_inventory_invalid WHERE kind=? AND contract_address=UNHEX(?)',args)
 if(bad)return withheld('INCONSISTENT_EVENT_HISTORY')
 const [total]=await q(`SELECT ${budget} CAST(COUNT(*) AS CHAR) total FROM dwe_token_inventory_entry WHERE kind=? AND contract_address=UNHEX(?)`,args)
 const order=kind==='fungible'?'value DESC,item ASC':'item ASC'
 const rows=await q(`SELECT ${budget} LOWER(HEX(item)) item,LOWER(HEX(value)) value FROM dwe_token_inventory_entry WHERE kind=? AND contract_address=UNHEX(?) ORDER BY ${order} LIMIT 26 OFFSET ?`,[...args,offset])
 return {status:good,rows:rows.slice(0,25).map(r=>decode(r,kind)),total:total.total,hasMore:rows.length>25}
}
async function walletInventory(q,t,account,kind,offset){
 if(!await ready(q,t))return null
 const k=kind==='fungible'?1:2,field=kind==='fungible'?'item':'value'
 const rows=await q(`SELECT ${budget} LOWER(HEX(i.contract_address)) contract,LOWER(HEX(i.item)) item,LOWER(HEX(i.value)) value FROM dwe_token_inventory_entry i JOIN contract c ON c.address=i.contract_address AND c.vm='evm' LEFT JOIN dwe_token_inventory_invalid b ON b.kind=i.kind AND b.contract_address=i.contract_address WHERE i.kind=? AND i.${field}=UNHEX(?) AND b.kind IS NULL ORDER BY i.contract_address,i.item LIMIT 26 OFFSET ?`,[k,padded(account),offset])
 const [excluded]=await q(`SELECT ${budget} CAST(COUNT(*) AS CHAR) total FROM dwe_token_inventory_invalid WHERE kind=?`,[k])
 return {rows:rows.slice(0,25).map(r=>({contract:r.contract,...decode(r,kind)})),hasMore:rows.length>25,invalidContractsExcluded:excluded.total}
}
module.exports={ready,decode,contractInventory,walletInventory}
