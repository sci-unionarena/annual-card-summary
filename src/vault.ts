import {install, type Bundle} from './pools.ts'
import type {Catalog} from './cards.ts'
const VERSION=1
const TABLES=['pools','matches','lessons','scratch'] as const
type Table=typeof TABLES[number]
const CACHE='ua.offline.v1.'
type Row={id:string}
let connection:Promise<IDBDatabase|null>|undefined
function open(){
  if(!connection)connection=new Promise<IDBDatabase|null>(resolve=>{
    let request:IDBOpenDBRequest
    let done=false
    const unavailable=()=>{done=true;resolve(null)}
    try{request=indexedDB.open('ua.deckstudio.vault',VERSION)}catch{return unavailable()}
    request.onerror=unavailable
    request.onblocked=unavailable
    request.onupgradeneeded=()=>{
      const db=request.result
      for(const key of TABLES)if(!db.objectStoreNames.contains(key))db.createObjectStore(key,{keyPath:'id'})
    }
    request.onsuccess=()=>{
      const db=request.result
      if(done){db.close();return}
      db.onversionchange=()=>{db.close();connection=undefined}
      resolve(db)
    }
  })
  return connection
}
function backup(table:Table){return JSON.parse(localStorage.getItem(CACHE+table)||'[]') as Row[]}
export async function listRows<T extends Row>(table:Table):Promise<T[]>{
  const db=await open()
  if(!db)return backup(table) as T[]
  return new Promise((resolve,reject)=>{
    const request=db.transaction(table,'readonly').objectStore(table).getAll()
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
export async function editRows<T extends Row>(table:Table,items:T[],remove:string[]=[]):Promise<void>{
  const db=await open()
  if(!db){
    const rows=new Map(backup(table).map(r=>[r.id,r]))
    for(const id of remove)rows.delete(id)
    for(const item of items)rows.set(item.id,item)
    localStorage.setItem(CACHE+table,JSON.stringify([...rows.values()]))
    return
  }
  return new Promise<void>((resolve,reject)=>{
    const tx=db.transaction(table,'readwrite')
    tx.oncomplete=()=>resolve()
    tx.onabort=tx.onerror=()=>reject(tx.error)
    const store=tx.objectStore(table)
    for(const id of remove)store.delete(id)
    for(const row of items)store.put(row)
  })
}
export type PoolRow={id:string;date:number;bundle:Bundle}
export const userPools=new Map<string,PoolRow>()
export async function restorePools(db:Catalog){
  const rows=await listRows<PoolRow>('pools')
  for(const row of rows.sort((a,b)=>a.date-b.date)){
    install(db,row.bundle);userPools.set(row.id,row)
  }
}
export async function acceptGroups(db:Catalog,bundles:Bundle[]){
  const newRows=bundles.filter(b=>!db.titles.has(b.token)).map((bundle,i)=>({id:bundle.token,date:Date.now()-i,bundle}))
  let cached=true
  try{if(newRows.length)await editRows('pools',newRows)}catch{cached=false}
  for(const row of newRows.reverse()){
    install(db,row.bundle);userPools.set(row.id,row)
  }
  return cached
}
export async function dropPool(db:Catalog,id:string){
  if(!userPools.has(id))return
  await editRows('pools',[],[id])
  userPools.delete(id)
  db.works=db.works.filter(w=>w.id!==id)
  db.titles.delete(id)
  db.all=db.all.filter(c=>{if(c.series!==id)return true;db.byId.delete(c.id);return false})
}
