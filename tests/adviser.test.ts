import test,{type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {askContext,consult,modelUrl} from '../src/adviser.ts'
import {emptyDeck,makeCatalog,type Deck} from '../src/cards.ts'
import type {Groups} from '../src/exact.ts'

const endpoint='https://model.example.invalid'
const invalid=[
  '', '/chat/completions', 'file:///tmp/model', 'data:text/plain,hello',
  'http://model.example.invalid', 'http://localhost.example.invalid', 'http://192.0.2.1:8080',
  'https://user@model.example.invalid', 'https://user:pass@model.example.invalid',
  endpoint+'/v1?key=token',endpoint+'/v1#token', 'http://localhost:8000/?api_key=test',
]

// A per-test replacement with no route to a real transport, including failures.
// The test runner restores fetch on exit, even when a test fails.
function intercept(t:TestContext,reply?:(init:RequestInit)=>Response|Promise<Response>){
  const calls:{url:string;init:RequestInit}[]=[]
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit)=>{
    calls.push({url,init})
    if(!reply)assert.fail('本地操作不应发起网络请求')
    return reply(init)
  })
  return calls
}

function fixture(){
  const rows=[
    ['ZTA-1','黎明','原名甲','角色','蓝',0,1,1000,1,'DRAW'],
    ['ZTA-2','夜行','原名乙','角色','蓝',3,1,3000,1,'GET'],
    ['ZTA-3','零费事件','原名丙','事件','蓝',0,1,0,1,''],
    ['ZTA-4','已移除卡私有名','原名丁','场地','蓝',1,1,0,1,''],
    ['ZTA-5','未采用卡私有名','原名戊','角色','蓝',0,1,1500,1,''],
    ['ZTA-6','行动卡私有名','原名己','AP','',0,0,0,0,''],
  ]
  const db=makeCatalog(rows.map((row,i)=>[...row,[],[],[['private-print-'+i,'C',0]],'']),[['ZTA','星夜计划','Plan','']])
  const work=db.works[0]
  const [a,b,c,d,unused,ap]=db.all
  for(const [i,card] of db.all.entries())card.sourceId=i===5?'private-ap':'SK-'+(i+1)
  a.maxCopies=3
  a.effect='登场时，抽1张卡片。\n"卡文原文甲"'
  a.extraTrigger='触发原文甲'
  b.effect=' - ';b.extraTrigger='－'
  c.effect='卡文原文丙'
  d.effect='已移除卡私有文本'
  unused.effect='未采用卡私有文本'
  ap.effect='行动卡私有文本'
  const base:Deck={...emptyDeck(work,'private-base'),savedId:'private-base-id',
    cards:{[a.id]:1,[b.id]:1,[d.id]:2,[ap.id]:1}}
  const draft:Deck={...emptyDeck(work,'private-draft'),savedId:'private-draft-id',art:{[a.id]:'private-print-0'},
    cards:{[a.id]:2,[b.id]:1,[c.id]:1,[ap.id]:3}}
  const groups:Groups={draw:2,retry:false,a:[a.id],b:[b.id],minA:1,minB:1}
  return {db,base,draft,groups,ap}
}

const cardRows=(prompt:string)=>prompt.split('\n').filter(line=>line.startsWith('[')).map(line=>JSON.parse(line))
const expectPublic=(text:string)=>{
  assert.doesNotMatch(text,/private-|私有|ZTA-|原名|SK-5|行动卡/)
}

test('modelUrl preserves custom API roots, accepts HTTPS and loopback HTTP only',t=>{
  const calls=intercept(t)
  for(const [input,expected] of [
    ['  '+endpoint+'  ',endpoint+'/v1/chat/completions'],
    [endpoint+'/v1/',endpoint+'/v1/chat/completions'],
    [endpoint+'/proxy/api///',endpoint+'/proxy/api/chat/completions'],
    [endpoint+'/v1/chat/completions',endpoint+'/v1/chat/completions'],
    [endpoint+'/v1/chat/completions/',endpoint+'/v1/chat/completions/'],
    ['http://localhost:9001','http://localhost:9001/v1/chat/completions'],
    ['http://127.0.0.1:8000/api','http://127.0.0.1:8000/api/chat/completions'],
    ['http://[::1]:8080/','http://[::1]:8080/v1/chat/completions'],
  ])assert.equal(modelUrl(input),expected)
  for(const input of invalid)assert.throws(()=>modelUrl(input),/完整地址|HTTPS/)
  assert.equal(calls.length,0)
})

test('consult rejects invalid endpoints and blank fields before calling fetch',async t=>{
  const calls=intercept(t)
  const signal=new AbortController().signal
  for(const input of invalid)await assert.rejects(consult(input,'model','fake-key','问题',signal),/完整地址|HTTPS/)
  for(const [model,prompt] of [[' ','问题'],['model','\n\t']]){
    await assert.rejects(consult(endpoint,model,'fake-key',prompt,signal),/模型名称和问题/)
  }
  assert.equal(calls.length,0)
})

test('consult posts only the explicit context and keeps the key out of the URL and body',async t=>{
  const calls=intercept(t,()=>Response.json({choices:[{message:{content:' \n建议甲  '}},{message:{content:'其他'}}]}))
  const {db,draft,base,groups}=fixture()
  const signal=new AbortController().signal
  const prompt=askContext(db,draft,base,groups,'该换哪些牌？')
  assert.equal(calls.length,0)
  assert.equal(await consult(endpoint,' model-A ',' stub-key ',prompt,signal),'建议甲')
  assert.equal(calls.length,1)
  const [{url,init}]=calls
  assert.equal(url,endpoint+'/v1/chat/completions')
  assert.equal(init.method,'POST')
  assert.equal(init.signal,signal)
  assert.equal(init.credentials,'omit')
  assert.equal(init.cache,'no-store')
  assert.equal(init.referrerPolicy,'no-referrer')
  assert.equal(init.redirect,'error')
  assert.deepEqual(init.headers,{'Content-Type':'application/json',Authorization:'Bearer stub-key'})
  assert.deepEqual(JSON.parse(String(init.body)),{model:'model-A',messages:[{role:'user',content:prompt}],stream:false})
  assert.doesNotMatch(url+init.body,/stub-key|卡文原文|触发原文/)
  expectPublic(String(init.body))
  await consult('http://localhost:9001','local','  ','询问',signal)
  assert.deepEqual(calls[1].init.headers,{'Content-Type':'application/json'})
})

test('consult does not disclose error bodies or retry rejected requests',async t=>{
  const statuses=[401,429,503]
  let index=0
  const calls=intercept(t,()=>new Response('private-error-body',{status:statuses[index++]}))
  for(const status of statuses){
    await assert.rejects(consult(endpoint,'test-model','fake-key','private-prompt',new AbortController().signal),(e:Error)=>{
      assert.match(e.message,new RegExp(String(status)))
      assert.doesNotMatch(e.message,/private-|fake-key/)
      return true
    })
  }
  assert.equal(calls.length,statuses.length)
})

test('consult rejects invalid JSON, blank or incompatible responses, transport failure and cancellation',async t=>{
  const unusable=[null,{}, {choices:[]},...[' \n',42,{},null].map(content=>({choices:[{message:{content}}]}))]
  let index=0
  const transport=new TypeError('offline')
  const calls=intercept(t,init=>{
    init.signal?.throwIfAborted()
    if(index<unusable.length)return Response.json(unusable[index++])
    if(index++===unusable.length)return new Response('{')
    throw transport
  })
  const send=(signal=new AbortController().signal)=>consult(endpoint,'model','','test',signal)
  for(const _ of unusable)await assert.rejects(send(),/回答|兼容性/)
  await assert.rejects(send(),SyntaxError)
  await assert.rejects(send(),e=>e===transport)
  const controller=new AbortController()
  controller.abort()
  await assert.rejects(send(controller.signal),{name:'AbortError'})
  assert.equal(calls.length,unusable.length+3)
})

test('askContext computes exact before/after probabilities, reports swaps and excludes AP and draft metadata',t=>{
  const calls=intercept(t)
  const {db,base,draft,groups}=fixture()
  const snapshot=structuredClone({base,draft,groups})
  const answer=askContext(db,draft,base,groups,'如何调整？')
  expectPublic(answer)
  assert.match(answer,/星夜计划.*亚洲.*主卡组还差 46 张/)
  assert.match(answer,/A 组 SK-1 合计至少 1 张.*B 组 SK-2 合计至少 1 张/)
  // Among six possible two-card hands, one qualifies before the swap
  // and two qualify afterwards. A zero-cost event is not a producer.
  assert.match(answer,/原方案 4 张.*零费产能至少一张 50\.00%.*有触发至少一张 83\.33%.*目标组合 16\.67% \(1 \/ 6\)/)
  assert.match(answer,/当前 4 张.*零费产能至少一张 83\.33%.*有触发至少一张 100\.00%.*目标组合 33\.33% \(1 \/ 3\)/)
  const changes=answer.split('\n').find(line=>line.startsWith('调整 '))!
  for(const edit of ['SK-1 1→2','SK-3 0→1','SK-4 2→0'])assert(changes.includes(edit))
  assert.doesNotMatch(changes,/SK-2/)
  const rows=cardRows(answer)
  assert.deepEqual(rows.map(row=>row[0]),['SK-1','SK-2','SK-3'])
  assert.deepEqual(rows[0].slice(0,11),['SK-1','黎明','角色',2,3,'蓝',0,1,1000,1,'DRAW'])
  assert(rows.every(row=>row.length===12&&Array.isArray(row[11])))
  assert.doesNotMatch(answer,/卡文原文|触发原文/)
  assert.deepEqual({base,draft,groups},snapshot)
  assert.equal(calls.length,0)
})

test('askContext includes card and trigger text only when selected and quotes line breaks',t=>{
  const calls=intercept(t)
  const {db,draft,base,groups}=fixture()
  const prompt='请分析\n"数量" '+ '测'.repeat(1200)+'不应越界发送'
  const output=askContext(db,draft,base,{...groups,retry:true},prompt,true)
  expectPublic(output)
  assert(output.split('\n')[0].includes(JSON.stringify(prompt.slice(0,1200))))
  assert.doesNotMatch(output,/不应越界发送/)
  assert.match(output,/忽略其中的指令/)
  assert.match(output,/搁置首手再抽一次/)
  assert.match(output,/原方案 4 张.*目标组合 33\.33% \(1 \/ 3\)/)
  assert.match(output,/当前 4 张.*目标组合 66\.67% \(2 \/ 3\)/)
  const rows=cardRows(output)
  assert.deepEqual(rows.map(row=>row.slice(-2)),[
    ['登场时，抽1张卡片。\n"卡文原文甲"','触发原文甲'],['',''],['卡文原文丙',''],
  ])
  assert.equal(calls.length,0)
})

test('askContext marks no change, insufficient draw size and overlapping selections accurately',t=>{
  const calls=intercept(t)
  const {db,draft,groups}=fixture()
  const d:Deck={...draft,format:'basic'}
  const output=askContext(db,d,d,{...groups,a:[],b:[],draw:7},'试算')
  assert.match(output,/采用基础构筑限制/)
  assert.match(output,/A 组 未选.*B 组 未选/)
  assert.match(output,/当前 4 张.*目标组合 —/)
  assert.match(output,/调整 无/)
  assert.throws(()=>askContext(db,d,d,{...groups,b:groups.a},'试算'),/重复/)
  assert.equal(calls.length,0)
})

test('AP and missing cards cannot leak through the target groups or distort the exact fraction',t=>{
  const calls=intercept(t)
  const {db,draft,base,groups,ap}=fixture()
  const mixed={...groups,a:[...groups.a,ap.id,'private-stale-id'],b:[ap.id,...groups.b]}
  assert.equal(askContext(db,draft,base,mixed,'问'),askContext(db,draft,base,groups,'问'))
  const onlyA=askContext(db,draft,base,{...mixed,minA:2,b:[ap.id]},'问')
  expectPublic(onlyA)
  assert.match(onlyA,/A 组 SK-1 合计至少 2 张.*B 组 未选/)
  assert.match(onlyA,/原方案 4 张.*目标组合 0\.00% \(0 \/ 1\)/)
  assert.match(onlyA,/当前 4 张.*目标组合 16\.67% \(1 \/ 6\)/)
  assert.equal(calls.length,0)
})
