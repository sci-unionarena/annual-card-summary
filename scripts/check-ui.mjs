// Headless React interaction checks in a memory-only XML DOM. No network,
// OS browser, layout, clipboard, or persisted player data is involved.
import {DOMImplementation} from '@xmldom/xmldom'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {setTimeout as delay} from 'node:timers/promises'
const mode=process.argv.includes('--arena')?'arena':'lab'
const file=readFileSync(new URL('../dist/'+mode+'.html',import.meta.url),'utf8')
if(mode==='arena')assert(file.includes('data-start="arena"'))
const root=new DOMImplementation().createDocument('http://www.w3.org/1999/xhtml','html',null)
const doc=root.documentElement,proto=Object.getPrototypeOf(doc)
const create=(tag,parent,id)=>{
  const node=root.createElement(tag)
  if(id)node.setAttribute('id',id)
  parent.appendChild(node)
  return node
}
const body=create('body',doc),app=create('div',body,'root')
const payload=create('script',body,'localText')
payload.textContent=file.split('id="localText">')[1].split('</script>')[0]
const nodes=(tag,from=app)=>Array.from(from.getElementsByTagName(tag))
const labelled=(name,from=app)=>nodes('*',from).find(n=>n.getAttribute('aria-label')===name)
const hasClass=(n,c)=>n?.getAttribute?.('class')?.split(' ').includes(c)
const matches=(n,q)=>q.startsWith('.')?hasClass(n,q.slice(1)):n.nodeName===q
const many=(q,from)=>nodes('*',from).filter(n=>matches(n,q))
const first=(q,from)=>many(q,from)[0]
const listeners=new WeakMap()
const events={
  addEventListener(type,f,options){
    if(!listeners.has(this))listeners.set(this,[])
    listeners.get(this).push({type,f,capture:options===true||!!options?.capture})
  },
  removeEventListener(type,f){
    listeners.set(this,(listeners.get(this)??[]).filter(ev=>ev.type!==type||ev.f!==f))
  },
}
Object.assign(proto,events,{
  scrollIntoView(){},focus(){},select(){},
  closest(q){for(let x=this;x;x=x.parentNode)if(matches(x,q))return x;return null},
  querySelector(q){return first(q,this)},
  remove(){this.parentNode?.removeChild(this)},
})
Object.defineProperties(proto,{
  defaultValue:{get(){return this._defaultValue??''},set(v){this._defaultValue=v;if(this._value===undefined&&this.nodeName==='textarea')this.textContent=v}},
  value:{get(){return this._value??this.getAttribute('value')??this._defaultValue??''},set(v){this._value=String(v)}},
  style:{get(){return this._style??={setProperty(key,v){this[key]=v}}}},
  options:{get(){return nodes('option',this)}},
  disabled:{get(){return this.hasAttribute('disabled')}},
  classList:{get(){return {add(){},remove(){}}}},
})
Object.assign(root,events,{body,activeElement:body,hidden:false})
doc.dataset={online:'no',start:mode}
function memory(){
  const map=new Map()
  return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)}
}
const storage=memory()
let seed=6
const fixed=Object.create(Math)
fixed.random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
const env={Math:fixed,...events,scrollTo(){},console,document:root,atob,TextDecoder,TextEncoder,URL,URLSearchParams,structuredClone,
  localStorage:storage,sessionStorage:memory(),performance,crypto,AbortController,
  location:{protocol:'http:',hash:'',pathname:'/'+mode+'.html',search:'',origin:'http://localhost'},navigator:{userAgent:'node'},
  HTMLIFrameElement:class {},HTMLElement:proto.constructor,
  HTMLSelectElement:class {},HTMLInputElement:class {},HTMLTextAreaElement:class {},
  setTimeout,clearTimeout,queueMicrotask,setImmediate,clearImmediate,
  requestAnimationFrame:fn=>setTimeout(fn,1),
  fetch(){throw Error('Unexpected network request')}}
env.window=env.self=root.defaultView=env
const errors=[]
env.reportError=e=>errors.push(e)
const bundle=file.slice(file.indexOf('</script><script>')+17).split('</script>')[0]
runInNewContext(bundle,env,{filename:'studio-build.js',timeout:30000})
async function waitFor(test){
  for(let t=0;t<120;t++){
    if(errors.length)throw errors[0]
    if(test())return
    await delay(25)
  }
  throw Error('Missing UI '+String(test)+' '+app.textContent.slice(-250))
}
const button=(text,from)=>nodes('button',from).find(b=>b.textContent.trim()===text)
async function click(node,from,type='click'){
  const target=typeof node==='string'?button(node,from):node
  assert(target,'Missing '+String(node)+' '+app.textContent.slice(-160))
  assert.equal(target.disabled,false,'Disabled '+target.textContent)
  const path=[]
  for(let n=target;n;n=n.parentNode)path.push(n)
  const event={type,button:0,target,bubbles:true,preventDefault(){},stopPropagation(){}}
  for(const capture of [true,false])for(const n of capture?path.toReversed():path){
    for(const l of listeners.get(n)??[])if(l.type===type&&l.capture===capture)l.f.call(n,event)
  }
  await delay(15)
  if(errors.length)throw errors[0]
}
if(mode==='arena'){
  const {checkArena}=await import('./check-arena-ui.mjs')
  await checkArena({root,storage,nodes,labelled,hasClass,many,first,button,waitFor,click})
  if(process.argv.includes('--example')){
    const output=process.argv[process.argv.indexOf('--example')+1]
    // Emit one synthetic fixture only. Never export the lesson or use the
    // player's workspace. The example template is from sample-games.mjs.
    const template=JSON.parse(readFileSync(output+'/体验战绩.json','utf8'))
    const [match]=JSON.parse(storage.getItem('ua.offline.v1.matches'))
    template.matches=[{...match,date:template.created,id:'fx-coach-demo-8',title:'演示 · 指导与检索'}]
    assert(!template.pools.length&&!template.lessons.length&&!template.workspace.saved.length&&!template.scratch.length)
    writeFileSync(output+'/人机指导演示.json',JSON.stringify(template))
  }
}else{
await waitFor(()=>first('.tune-card'))
assert.equal(root.getElementById('localText'),null)
assert.match(first('.tune-title').textContent,/50 \/ 50/)
console.log('Full database mounted')
await click(first('.look-toggle'))
const locateLookup=code=>nodes('button',first('.look-list')).find(n=>n.textContent.includes(code))
await click(locateLookup('ARK-1-047'))
assert.match(first('.look-numbers').textContent,/26\.79%.*15 \/ 56.*2 \/ 49/)
await click(locateLookup('ARK-1-056'))
assert.match(first('.look-numbers').textContent,/99\.81%.*2627 \/ 2632.*42 \/ 49/)
const known=labelled('ARK-1-056 另见目标')
known.value='2'
await click(known,null,'change')
assert.match(first('.look-known').textContent,/剩余 47 张，目标 40 张/)
await click('查看发动卡原文与张数 →')
assert(first('.tune-info'))
await click(labelled('减少 ARK-1-056'))
assert.match(first('.look-numbers').textContent,/41 \/ 48/)
await click('撤销')
assert.match(first('.look-numbers').textContent,/42 \/ 49/)
await click(first('.look-toggle'))
console.log('Verified lookup clauses, physical copies and undo')
await click(many('.tune-card').find(n=>n.textContent.includes('ARK-2-022')))
await waitFor(()=>first('.energy-source'))
assert.match(first('.energy-source').textContent,/繁中 【藍】.*日版 【青青】.*2 点/)
const ark=many('.tune-card').find(n=>n.textContent.includes('ARK-1-048'))
await click(ark)
await waitFor(()=>first('.pf-pair'))
assert.match(first('.pf-pair').textContent,/2 张搭配 12 张/)
for(const text of many('.pf-text')){
  const tags=nodes('button',text)
  assert(tags.length>0)
  for(const tag of tags){
    await click(tag)
    assert.equal(first('mark',text).textContent,tag.getAttribute('title'))
  }
}
await click('用此组合替换 A、B 组并精算')
assert(first('.tune-advanced').hasAttribute('open'))
assert.match(first('.tune-advanced').textContent,/A × 2.*B × 12/)
for(const code of ['ARK-1-045','ARK-1-047','ARK-2-017']){
  assert.equal(labelled(code+' B 组').getAttribute('aria-pressed'),'true')
}
assert(first('.tune-odds').textContent.includes(first('b',first('.pf-pair')).textContent))
console.log('Verified references, body/trigger highlights and grouped raid targets')
await click(first('.tune-card'))
await waitFor(()=>first('.copy-comparison'))
assert.match(first('.copy-comparison').textContent,/14.00%/)
await click(labelled('按 2 张调整此卡'))
await click('询问大模型 · 此卡放几张合适？')
await waitFor(()=>labelled('组牌问题'))
assert.match(labelled('组牌问题').value,/当前 2 张.*14\.00%/)
console.log('Single-card math and model question OK')
await click(labelled('按 3 张调整此卡'))
assert.match(labelled('组牌问题').value,/当前 3 张/)
await click('查看发送内容')
assert.match(labelled('发送内容').value,/当前 49 张/)
assert.match(labelled('发送内容').value,/检索按印刷名称.*\nARK-/)
await waitFor(()=>first('.last-card'))
const offers=nodes('button',first('.last-card'))
assert(offers.length>=2&&offers.length<=3)
const next=offers.find(b=>!b.getAttribute('aria-label').includes('ARK-1-045'))
assert(next)
await click(next)
assert.match(first('.tune-title').textContent,/50 \/ 50/)
assert(!first('.last-card'))
assert.equal(many('.edited').length,2)
const prompt=labelled('发送内容').value
assert.match(prompt,/当前 50 张/)
assert.match(prompt,/产能说明 ARK-2-022.*2 点/)
assert.match(prompt,/4→3/)
assert(!button('保存方案').disabled)
await click('保存方案')
await click('微调版 vs 原方案 →')
await waitFor(()=>first('.prism-setup')&&button('运行 50 局'))
await click('10 局',first('.prism-setup'))
await click('运行 10 局')
await waitFor(()=>many('.prism-record').length===10)
const games=JSON.parse(storage.getItem('ua.offline.v1.matches'))
assert.equal(games.length,10)
for(const g of games){
  const [a,b]=g.setup.sides
  assert.match(a.label,/微调/)
  assert.notEqual(a.label,b.label)
  assert.equal(Object.keys({...a.recipe,...b.recipe}).reduce((n,k)=>n+Math.abs((a.recipe[k]||0)-(b.recipe[k]||0)),0),2)
  assert(g.steps.every(s=>s.trace.reason&&s.trace.top.length))
}
console.log('Verified manual count change, model preview, completion, save and 10 traced matches')
assert.match(first('.pair-report').textContent,/5 组完整对照/)
await click(first('.cd-head'))
await waitFor(()=>first('.cd-move'))
await click(first('.cd-move'))
assert(first('.cd-result'))
assert(many('.cd-move').some(n=>n.getAttribute('data-optimal')==='true'))
assert(!storage.getItem('ua.offline.v1.lessons'))
for(let i=0;i<12&&button('下一题');i++){
  await click('下一题')
  assert(!first('.cd-result'))
  await click(first('.cd-move',first('.cd-footer')))
}
assert(first('.cd-summary'))
const retryButton=nodes('button',first('.cd-result')).find(n=>n.textContent.includes('只练错题'))
assert(retryButton)
await click(retryButton)
assert.match(first('.cd-status').textContent,/错题重练 1/)
assert(!first('.cd-result'))
assert(many('.cd-move').every(n=>n.getAttribute('data-optimal')==='false'))
await click(first('.cd-move'))
assert.match(first('.cd-result').textContent,/这题上次与最优相差/)
const afterRetry=first('.cd-status').textContent
await click(first('.cd-head'))
await click(first('.cd-head'))
assert.equal(first('.cd-status').textContent,afterRetry)
assert(first('.cd-result'))
assert.deepEqual(JSON.parse(storage.getItem('ua.offline.v1.matches')),games)
console.log('Paired report, last-move drill, retry and progress OK')
await click(first('.ur-head'))
await waitFor(()=>first('.ur-unit'))
await click(first('.ur-link'))
await waitFor(()=>first('.dr-option'))
assert.match(first('.dr').textContent,/当时的 AI 推荐/)
await click(labelled('回到起手'))
await waitFor(()=>first('.dr').textContent.includes('第 1 步'))
await click(nodes('button',first('.dr')).find(b=>!b.disabled))
await click('保存这步指导')
await waitFor(()=>first('.dr-teach').textContent.includes('已记录此选择'))
await click(first('.lr-toggle'))
await waitFor(()=>first('.lr-body')?.textContent.includes('同局面命中'))
assert(first('.lr-locate')&&first('.lr-sides'))
await click(first('.lr-check'))
await waitFor(()=>first('.lr-trials')?.textContent.includes('忽略该条会首选'))
console.log('Verified before/after coaching and temporary omission on a saved position')
assert.equal(JSON.parse(storage.getItem('ua.offline.v1.lessons')).length,1)
assert.deepEqual(JSON.parse(storage.getItem('ua.offline.v1.matches')),games)
await click('从改走后继续实操')
await waitFor(()=>button('暂停并返回'))
await click('暂停并返回')
await click('智能组牌',first('.main-nav'))
await waitFor(()=>first('.tune-row'))
assert.equal(many('.edited').length,2)
assert.equal(labelled('发送内容').value,prompt)
console.log('Verified per-card report, replay choices, coaching, fork and unchanged original games')
console.log('Retained modified list and exact model request across tabs')


await click(many('.lab-candidate').find(n=>n.textContent.includes('整合运动')))
await waitFor(()=>many('.tune-card').some(n=>n.textContent.includes('ARK-1-007')))
await click(many('.tune-card').find(n=>n.textContent.includes('ARK-1-007')))
await waitFor(()=>first('.pf-swap'))
assert.match(first('.pf-swap').textContent,/8\.75%/)
await click('应用底座调整 · 可撤销')
assert.match(first('.pf-pair').textContent,/3 张搭配 2 张/)
assert.match(first('.pf-pair').textContent,/8\.75%/)
assert.match(first('.tune-title').textContent,/50 \/ 50/)
assert.equal(many('.edited').length,2)
await click('撤销',first('.tune-title'))
assert.equal(many('.edited').length,0)
assert(first('.pf-swap'))
console.log('Raid base adjustment and atomic undo verified')

await click(first('.look-toggle'))
assert.match(first('.look-numbers').textContent,/100\.00%/)
assert(!first('.look-tip'))
await click(many('.lab-candidate').find(n=>n.textContent.includes('场外 · 费用 = 0')))
if(!first('.look-list'))await click(first('.look-toggle'))
const boost=labelled('ARK-1-005 应用检索替换')
await click(boost)
assert.match(first('.look-numbers').textContent,/98\.81%/)
await click('撤销',first('.tune-title'))
assert.match(first('.look-numbers').textContent,/98\.45%/)
const picker=labelled('选择组牌作品')
picker.value='KMY'
await click(picker,null,'change')
await waitFor(()=>many('.lab-candidate').some(n=>n.textContent.includes('锻刀村')))
await click(many('.lab-candidate').find(n=>n.textContent.includes('锻刀村')))
await waitFor(()=>first('.look-toggle')?.textContent.includes('有空检索'))
if(!first('.look-cover'))await click(first('.look-toggle'))
assert.match(first('.look-cover').textContent,/2 种检索从零目标变为有目标/)
await click('应用补强版 · 可撤销')
assert(!first('.look-cover'))
assert.match(first('.tune-title').textContent,/50 \/ 50/)
for(const code of ['KMY-3-025','KMY-3-029'])assert.match(locateLookup(code).textContent,/26\.79%/)
await click('撤销',first('.tune-title'))
assert(first('.look-cover'))
assert.equal(many('.edited').length,0)
console.log('Lookup swap and shared targets verified across titles')

picker.value='HTR'
await click(picker,null,'change')
await waitFor(()=>many('.lab-candidate').some(n=>n.textContent.includes('磊札攻略组')))
await click(many('.lab-candidate').find(n=>n.textContent.includes('磊札攻略组')))
await waitFor(()=>first('.look-toggle')?.textContent.includes('检索缺组'))
if(!first('.look-cover'))await click(first('.look-toggle'))
await click(locateLookup('HTR-2-013'))
assert.match(first('.look-cover').textContent,/取满 0\.00% → 6\.40%/)
assert.match(first('.look-numbers').textContent,/26\.79%.*取满 2 张0\.00%/)
await click('应用补强版 · 可撤销')
assert.match(first('.look-numbers').textContent,/47\.17%.*取满 2 张6\.40%/)
assert.match(first('.look-groups').textContent,/各取一张/)
const groupB=labelled('HTR-2-013 另见 B')
groupB.value='2'
await click(groupB,null,'change')
assert.match(first('.look-known').textContent,/目标 2 张.*取满 0\.00%/)
await click('撤销',first('.tune-title'))
assert.equal(many('.edited').length,0)
assert(first('.look-cover'))
console.log('Grouped search, required slots, known cards and one-step undo OK')

const returnPicker=labelled('选择组牌作品')
returnPicker.value='ARK'
await click(returnPicker,null,'change')
await waitFor(()=>many('.lab-candidate').some(n=>n.textContent.includes('罗德岛制药')))
await click('全卡池',first('.tune-tools'))
const special=()=>many('.tune-card').find(n=>n.textContent.includes('ARK-2-073'))
for(let k=0;k<6&&!special();k++){
  const next=nodes('button',first('.tune-list')).find(n=>n.textContent.includes('更多卡牌'))
  if(!next)break
  await click(next)
}
await click(special())
assert.match(first('.look-reading',first('.tune-info')).textContent,/BP 总和.*7500/)
console.log('Conditional effect reading visible when browsing the full pool')
}
