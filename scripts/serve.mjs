// Static HTML and an optional short-lived, same-origin view of public catalog
// thumbnails. All allowed upstream paths are derived from our checked-in index.
// No upload endpoint, user data, cookies, external URL argument or persistent scans.
import http from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
const port=Number(process.env.PORT || 3000)
const records=JSON.parse(await readFile('public/data/cards.json','utf8'))
const allowed=new Set()
for(const row of records)for(const [code,,tc] of row[12]){
  const file=code.replace('/','_').replace('★','_s')+'.png'
  allowed.add('jp/'+file)
  if(tc)allowed.add('tc/'+file)
}
const memo=new Map(),pending=new Map(),queue=[]
let concurrent=0,bytes=0
const CAP=96*1024*1024
async function loadArt(id){
  const [lang,file]=id.split('/')
  const uri='https://www.unionarena-tcg.com/'+lang+'/images/cardlist/card/'+file+(lang==='tc'?'?v5':'?v9')
  const r=await fetch(uri,{redirect:'error',headers:{accept:'image/png'},signal:AbortSignal.timeout(12000)})
  if(!r.ok||!r.headers.get('content-type')?.includes('image/')||Number(r.headers.get('content-length'))>2_500_000)throw new Error('upstream unavailable')
  const image=Buffer.from(await r.arrayBuffer())
  if(image.byteLength>2_500_000||image.length<64||image.readUInt32BE(0)!==0x89504e47)throw new Error('card image unavailable')
  while(memo.size && bytes+image.length>CAP){
    const old=memo.keys().next().value
    bytes-=memo.get(old).image.length
    memo.delete(old)
  }
  memo.set(id,{image,expires:Date.now()+1000*60*60*6})
  bytes+=image.length
  return image
}
function pump(){
  if(concurrent>=4||!queue.length)return
  const [id,resolve,reject]=queue.shift()
  concurrent++
  loadArt(id).then(resolve,reject).finally(()=>{pending.delete(id);concurrent--;pump()})
}
function imageFor(id){
  const item=memo.get(id)
  if(item){
    memo.delete(id)
    if(item.expires>Date.now()){memo.set(id,item);return Promise.resolve(item.image)}
    bytes-=item.image.length
  }
  if(pending.has(id))return pending.get(id)
  if(queue.length>36)return Promise.reject(new Error('busy'))
  const work=new Promise((resolve,reject)=>queue.push([id,resolve,reject]))
  pending.set(id,work);pump();return work
}
let html,gz,stamp
async function render(){
  const now=(await stat('dist/index.html')).mtimeMs
  if(now===stamp)return
  const file=await readFile('dist/index.html','utf8')
  html=Buffer.from(file.replace('data-online="no"','data-online="yes"'))
  gz=gzipSync(html,{level:6});stamp=now
}
await render()
http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return}
  const url=req.url.split('?')[0]
  const send=(status,type,body,headers={})=>{
    if(res.destroyed)return
    res.writeHead(status,{...headers,'Content-Type':type,'Content-Length':body.length})
    res.end(req.method==='HEAD'?undefined:body)
  }
  try{
    if(url==='/'||url==='/index.html'){
      await render()
      const compress=/\bgzip\b/.test(req.headers['accept-encoding']||'')
      send(200,'text/html; charset=utf-8',compress?gz:html,{
        'Cache-Control':'no-cache','Vary':'Accept-Encoding',
        ...(compress?{'Content-Encoding':'gzip'}:{})
      })
    }else if(url.startsWith('/card/')&&allowed.has(url.slice(6))){
      const data=await imageFor(url.slice(6))
      send(200,'image/png',data,{'Cache-Control':'private, max-age=604800','Cross-Origin-Resource-Policy':'same-origin'})
    }else if(url==='/deck-studio.html'){
      const data=await readFile('dist/index.html')
      send(200,'text/html; charset=utf-8',data,{'Content-Disposition':'attachment; filename="UA-Deck-Studio.html"'})
    }else send(404,'text/plain',Buffer.from('Not found'))
  }catch(err){console.warn('Card source:',err.cause?.code || err.message);res.setHeader('X-Source-Status',String(err.cause?.code||err.name).replace(/[^a-zA-Z0-9_]/g,''));send(502,'text/plain',Buffer.from('Catalog source unavailable'),{'Cache-Control':'no-store'})}
}).listen(port,'0.0.0.0',()=>console.log('Deck Studio on 0.0.0.0:'+port))
