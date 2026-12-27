import {test} from 'node:test'
import assert from 'node:assert/strict'
import {EDITION,emptyDeck,makeCatalog,type Work} from '../src/cards.ts'
import {installEvidence,type Evidence} from '../src/evidence.ts'
import {compilePool,install} from '../src/pools.ts'
import {begin,apply,choices,toForce,type Setup,type Force} from '../src/battle.ts'
import type {BattleFx} from '../src/battleFx.ts'
import {lesson,simulate} from '../src/coach.ts'
import {readBackup,planMerge,type Archive} from '../src/backup.ts'
import {analyzeGames,recoverDeck,rememberForce,snapshotVersion} from '../src/arenaReport.ts'

const clock=1700000000000
const numbers=Array.from({length:13},(_,i)=>i)
const catalogue=()=>makeCatalog(numbers.map(i=>{
  const id='LAB-1-'+String(i+1).padStart(3,'0')
  return [id,'灯塔'+i,'灯塔'+i,'角色','蓝',1,1,1500,1,'',[],[],[['A/'+id,'U',0]],'']
}),[['LAB','灯塔','Lights','']])
const base=catalogue()
const deckFor=(w:Work)=>({...emptyDeck(w,'试航'),cards:Object.fromEntries(w.cards.map((c,i)=>[c.id,i===12?2:4]))})
const setup=(a:Force,b:Force=a):Setup=>({
  sides:[a,b],first:0,mode:'auto',styles:['均衡','稳守'],seed:311,trained:false,v:1,
})
function archive():Archive{
  return {format:'ua-deck-studio',version:1,created:clock,edition:EDITION,
    workspace:{active:'LAB',drafts:{LAB:emptyDeck(base.titles.get('LAB')!)},saved:[],favorites:[],layout:'grid'},
    pools:[],matches:[],lessons:[],scratch:[]}
}
function fixture(){
  const db=catalogue()
  const rows=[['卡号','卡名','类型','颜色','费用','特征','效果'],...numbers.map(i=>[
    'WAY-'+i,'班次'+i,i===0?'事件':'角色','蓝','1',i%2?'航线':'港口',
    i===0?'查看自己牌库顶3张牌，选择其中最多1张【特征：航线】加入手牌。':'【登场时】抽2张牌。'
  ])]
  const imported=compilePool(db,[{name:'航运',rows}])
  assert.deepEqual(imported.problems,[])
  const bundle=imported.groups[0]
  const deck=deckFor(install(db,bundle))
  const force=rememberForce(db,deck)
  const file=archive()
  file.pools.push({id:bundle.token,date:clock,bundle})
  file.scratch.push({id:'arena',guide:false,game:{id:'unfinished',date:clock,
    setup:setup(force,structuredClone(force)),steps:[],score:[0,0]}})
  return {db,file,deck,force}
}

test('自建卡表的检索和抽牌随存档迁移，预览不改接收方卡池，完整战绩可复现和去重',()=>{
  const {db,file,deck,force}=fixture()
  assert.equal(force.tokens[0].fx?.[0].op,'search')
  assert.deepEqual(force.tokens[1].fx,[{op:'draw',n:2}])
  file.matches.push(simulate(setup(force),'completed',[],clock))
  const data=JSON.stringify(file)
  const restored=readBackup(data,base)
  assert.deepEqual(restored,JSON.parse(data))
  assert.equal(planMerge(restored,restored).extra,0)
  assert.equal(base.titles.has(force.origin),false)
  assert.deepEqual(recoverDeck(db,restored.matches[0].setup.sides[0]).deck,deck)
  restored.pools=[]
  assert.equal(readBackup(JSON.stringify(restored),base).matches.length,1)
  assert.equal(readBackup(JSON.stringify(restored),db).matches.length,1)
})

test('有效指令也必须与卡池整队重编译一致，删掉备份内卡表不能绕过本机同版卡池',()=>{
  for(const edit of [
    (f:Force)=>{delete f.tokens[1].fx},
    (f:Force)=>{f.tokens[1].fx=[{op:'draw',n:1}]},
    (f:Force)=>{const x=f.tokens[0].fx![0];assert.equal(x.op,'search');if(x.op==='search')x.ids=[0]},
  ]){
    const {db,file,force}=fixture()
    edit(force)
    assert.equal(recoverDeck(db,force).deck,null)
    assert.throws(()=>readBackup(JSON.stringify(file),base),/快照/)
    file.pools=[]
    assert.throws(()=>readBackup(JSON.stringify(file),db),/快照/)
  }
})

test('已删除原卡表的独立回放仍在执行前拒绝越界下标、无效分组及额外字段',()=>{
  const {file,force}=fixture()
  file.pools=[]
  const search={op:'search',n:3,take:2,rest:'bottom',ids:[1,2]}
  for(const fx of [null,[],[{...search,ids:[force.tokens.length]}],[{...search,groups:[[1],[1]]}],
    [{...search,unique:[1,2]}],[{op:'draw',n:2,extra:'x'}],[{op:'draw',n:9}],Array(9).fill({op:'draw',n:1})]){
    Object.assign(force.tokens[0],{fx})
    assert.throws(()=>readBackup(JSON.stringify(file),base),/卡效/)
  }
})

test('两代旧战绩在当前卡池中按原规则重放，载入构筑才使用新效果',()=>{
  const db=catalogue()
  const entries:Evidence[]=db.all.map(c=>{
    const printing=c.prints[0].code
    return {id:c.id,work:c.series,name:c.name,type:c.kind,language:'jp',status:'effect_only',
      index:{cost:c.cost,ap:c.ap,bp:c.bp,gen:c.gen,color:c.color,triggerType:c.trigger},
      detail:{printing,id:c.id,generatedEnergy:'【青】',attribute:'-',effect:'【登場時】カードを2枚引く。',trigger:'-',
        url:'https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no='+printing},
      body:{timings:[],actions:['抽牌'],costs:[],conditions:[],zones:[],limitations:[],keywords:[],review:false,
        evidence:[{field:'actions',label:'抽牌',owner:'己方',start:5,end:13}]},
      life:null,review:[],conflicts:[],raid:null}
  })
  installEvidence(db,entries)
  const deck=deckFor(db.titles.get('LAB')!)
  const current=toForce(db,deck),previous=structuredClone(current),legacy=toForce(db,deck,true)
  for(const t of previous.tokens)delete t.fx
  assert.equal(snapshotVersion(db,deck,current),'current')
  assert.equal(snapshotVersion(db,deck,previous),'previous')
  assert.equal(snapshotVersion(db,deck,legacy),'legacy')
  const file=archive()
  file.matches=[simulate(setup(current,previous),'new',[],clock),simulate(setup(legacy),'old',[],clock)]
  const loaded=readBackup(JSON.stringify(file),db)
  for(const side of loaded.matches.flatMap(g=>g.setup.sides)){
    const restored=recoverDeck(db,side)
    assert.deepEqual(restored.deck,deck)
    assert.deepEqual(toForce(db,restored.deck!),current)
  }
  assert.deepEqual(loaded.matches,file.matches)
  const report=analyzeGames(loaded.matches)
  assert.equal(report.skipped,0)
  assert.equal(report.rows.length,3)
  assert.equal(report.rows.reduce((n,r)=>n+r.mirrors,0),1)
})

test('按卡号归一化检索目标，换顺序的同一构筑合并统计，保留效果差异',()=>{
  const {db,deck,force}=fixture()
  const reversed=toForce(db,{...deck,cards:Object.fromEntries(Object.entries(deck.cards).reverse())})
  const games=[simulate(setup(force,reversed),'reordered',[],clock)]
  const report=analyzeGames(games)
  assert.equal(report.skipped,0)
  assert.equal(report.rows.length,1)
  assert.equal(report.rows[0].mirrors,1)
  const wrong=structuredClone(reversed)
  const x=wrong.tokens.at(-1)!.fx![0]
  assert.equal(x.op,'search')
  if(x.op==='search')x.ids=[0]
  assert.equal(analyzeGames([simulate(setup(force,wrong),'altered',[],clock)]).rows.length,2)
})

test('抽牌后超过五张手牌的真实指导可迁移，超过整副主卡数量仍拒绝',()=>{
  const {file,force}=fixture()
  const s=setup(force)
  const first=begin(s)
  const draw=choices(s,first).find(a=>a.token>0)!
  const reply=apply(s,first,draw).board
  const next=apply(s,reply,choices(s,reply).find(a=>a.token>0)!).board
  assert.equal(next.state[next.turn].hand.length,6)
  const [before,after]=choices(s,next)
  const mark=lesson(s,next,before,after,'保留后续选择',clock)
  file.lessons.push(mark)
  assert.deepEqual(readBackup(JSON.stringify(file),base).lessons,[mark])
  const p=JSON.parse(mark.position)
  p[15]=Array(51).fill(p[15][0])
  mark.position=JSON.stringify(p)
  assert.throws(()=>readBackup(JSON.stringify(file),base),/指导手牌/)
})

test('重新排列 JSON 对象字段保留检索效果，变更指令内容无法冒充同一套牌',()=>{
  const {file,force}=fixture()
  const first=force.tokens[0]
  first.fx![0]=Object.fromEntries(Object.entries(first.fx![0]).reverse()) as BattleFx
  force.tokens[0]=Object.fromEntries(Object.entries(first).reverse()) as typeof first
  assert.equal(readBackup(JSON.stringify(file),base).scratch.length,1)
  const fx=first.fx![0]
  if(fx.op==='search')fx.rest='keep'
  assert.throws(()=>readBackup(JSON.stringify(file),base),/快照/)
})

test('多次回能与增援产生的真实局面可保存指导，异常资源数仍拒绝',()=>{
  const {file,force}=fixture()
  file.pools=[]
  const enemy=structuredClone(force)
  for(const t of force.tokens)t.fx=Array.from({length:8},()=>({op:'charge',n:8}))
  for(const t of enemy.tokens)t.fx=Array.from({length:8},()=>({op:'boost',n:8}))
  const s=setup(force,enemy)
  const start=begin(s)
  const next=apply(s,start,choices(s,start).find(a=>a.token>=0)!).board
  const second=apply(s,next,choices(s,next).find(a=>a.token>=0)!).board
  assert.ok(second.state[0].energy>15)
  assert.ok(Math.max(...second.state[1].power)>60)
  const [before,after]=choices(s,second)
  const mark=lesson(s,second,before,after,'高资源局面',clock)
  file.lessons=[mark]
  assert.deepEqual(readBackup(JSON.stringify(file),base).lessons,[mark])
  const p=JSON.parse(mark.position)
  p[5]=mark.energy=76
  mark.position=JSON.stringify(p)
  assert.throws(()=>readBackup(JSON.stringify(file),base),/资源/)
})
