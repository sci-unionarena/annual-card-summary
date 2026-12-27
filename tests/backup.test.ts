import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {EDITION,initialDeck,makeCatalog,type Catalog,type SavedDeck} from '../src/cards.ts'
import {compilePool,install} from '../src/pools.ts'
import {sampleRows} from '../src/sample.ts'
import {plansFor} from '../src/engines.ts'
import {toForce,begin,choices,apply,scores,type Setup,type Step} from '../src/battle.ts'
import {simulate,lesson} from '../src/coach.ts'
import {planMerge,readBackup,type Archive,type Merge} from '../src/backup.ts'

const read=(file:string)=>JSON.parse(readFileSync(new URL('../public/data/'+file+'.json',import.meta.url),'utf8'))
const base=makeCatalog(read('cards'),read('works'))
const scratch:Catalog={works:[...base.works],titles:new Map(base.titles),all:[...base.all],byId:new Map(base.byId)}
const sample=compilePool(base,[{name:'样例',rows:sampleRows()}]).groups[0]
const w=install(scratch,sample)
const [a,b]=plansFor(scratch,w)
const date=Date.now()
const deck:SavedDeck={...a.deck!,savedId:'deck-1',date}
const setup:Setup={sides:[toForce(scratch,deck),toForce(scratch,b.deck!)],mode:'auto',styles:['均衡','抢攻'],seed:42,v:1,trained:true,first:0}
const game=simulate(setup,'match-1')
const start=begin(setup),moves=choices(setup,start)
const teach=lesson(setup,start,moves[0],moves[1],'靠左')
const step:Step={...moves[1],proposed:moves[0],by:'coach',note:'靠左'}
const partial={id:'match-2',date,setup,steps:[step],score:scores(apply(setup,start,step).board)}
const empty=():Archive=>({
  format:'ua-deck-studio',created:date,edition:EDITION,version:1,
  workspace:{drafts:{ARK:initialDeck(base)},active:'ARK',favorites:[],saved:[],layout:'grid'},
  pools:[],matches:[],lessons:[],scratch:[]
})
function foreign():Archive{
  const d=empty()
  d.workspace={drafts:{[w.id]:deck},active:w.id,favorites:[w.cards[0].id],saved:[deck],layout:'list'}
  d.pools=[{id:sample.token,date,bundle:sample}]
  d.matches=[game]
  d.lessons=[teach]
  d.scratch=[{id:'arena',guide:true,game:partial}]
  return JSON.parse(JSON.stringify(d))
}
function combine(existing:Archive,m:Merge):Archive{
  return {...existing,workspace:m.workspace,pools:[...existing.pools,...m.pools],
    matches:[...existing.matches,...m.matches],lessons:[...existing.lessons,...m.lessons],scratch:[...existing.scratch,...m.scratch]}
}
const validate=(d:Archive)=>readBackup(JSON.stringify(d),base)
test('迁移前严格验证卡池、牌组、收藏、完赛快照、指导和未完成的对局，预览不修改数据库',()=>{
  const d=foreign()
  assert.deepEqual(validate(d),d)
  const m=planMerge(empty(),d)
  assert.equal(m.extra,7)
  assert.equal(m.workspace.active,w.id)
  assert.equal(m.workspace.layout,'list')
  assert.equal(m.workspace.saved.length,1)
  assert.equal(m.matches[0].id,'match-1')
  assert.equal(m.scratch[0].game.id,'match-2')
  assert.deepEqual(m.lessons[0],teach)
  assert.equal(base.titles.has(w.id),false)
  const next=validate(combine(empty(),m))
  assert.equal(planMerge(next,d).extra,0)
})
test('同编号不同内容保留两份，编辑中草稿另存，重复合并不产生重复项',()=>{
  const d=foreign(),prev=foreign()
  prev.workspace.saved[0].name='已有存档'
  prev.workspace.drafts[w.id].name='本地草稿'
  prev.matches[0].date--
  prev.lessons[0].note='旧版指导'
  d.workspace.drafts[w.id].name='远程草稿'
  const m=planMerge(prev,d)
  assert.equal(m.workspace.saved.length,3)
  assert.equal(m.converted,1)
  assert.equal(m.workspace.drafts[w.id].name,'本地草稿')
  assert.equal(m.workspace.saved[0].name,'已有存档')
  assert.ok(m.workspace.saved[2].name.startsWith('远程草稿'))
  assert.notEqual(m.matches[0].id,d.matches[0].id)
  assert.notEqual(m.lessons[0].id,d.lessons[0].id)
  const next=validate(combine(prev,m))
  assert.equal(planMerge(next,d).extra,0)
})
test('导入会拒绝错版、重复编号、非法牌数、无效引用、篡改后的卡池和无法复现的对局',()=>{
  const damage:((d:Archive)=>void)[]=[
    d=>d.edition='other',
    d=>d.workspace.favorites.push('missing'),
    d=>d.workspace.saved.push(d.workspace.saved[0]),
    d=>d.workspace.drafts[w.id].savedId='missing',
    d=>d.workspace.saved[0].cards[w.cards[0].id]=1000,
    d=>d.pools[0].bundle.items[0].name='内容变化',
    d=>d.pools[0].bundle.items[0].cost=-1,
    d=>d.pools[0].bundle.items[0].stock=Number.MAX_SAFE_INTEGER,
    d=>d.pools[0].bundle.items[0].official='unknown',
    d=>d.matches[0].setup.sides[0].tokens[0].name='换牌',
    d=>d.matches[0].setup.sides[0].tokens[0].count=0,
    d=>d.matches[0].steps[0].lane=13,
    d=>d.matches[0].score[0]++,
    d=>d.lessons[0].after.lane=4,
    d=>d.lessons[0].after.id='未持有',
    d=>d.scratch[0].game.steps[0].proposed={token:100,lane:2},
  ]
  for(const edit of damage){
    const incoming=foreign()
    edit(incoming)
    assert.throws(()=>validate(incoming),undefined,String(edit))
  }
  assert.equal(base.titles.has(w.id),false)
})
test('自定义卡池移除后，无需重新安装该卡池仍可迁移独立对局快照',()=>{
  const d=foreign()
  d.pools=[]
  d.workspace=empty().workspace
  const next=validate(d)
  assert.equal(next.matches.length,1)
  assert.equal(next.scratch.length,1)
})
test('官网牌组与默认草稿同样支持备份恢复',()=>{
  const d=empty()
  const official=plansFor(base,base.titles.get('ARK')!)[0].deck!
  d.workspace.saved=[{...official,date,savedId:'official'}]
  const side=toForce(base,official)
  d.matches=[simulate({...setup,sides:[side,side]},'official')]
  assert.deepEqual(validate(d),d)
})


test('兼容带构筑规则与异画的战绩，拒绝无效版本或未知规则',async()=>{
  const {rememberForce}=await import('../src/arenaReport.ts')
  const d=empty()
  const official=plansFor(base,base.titles.get('ARK')!)[0].deck!
  const key=Object.keys(official.cards)[0]
  const side=rememberForce(base,{...official,art:{[key]:base.byId.get(key)!.prints[0].code}})
  d.matches=[simulate({...setup,sides:[side,side]},'game-w-art')]
  assert.deepEqual(validate(d),d)
  side.original!.art[key]='invalid'
  assert.throws(()=>validate(d),/版本/)
  side.original!.art={}
  // @ts-expect-error Verifies rejection of an unsupported external value.
  side.original!.format='other'
  assert.throws(()=>validate(d),/构筑规则/)
})
test('已完赛的备份与本机未完对局同编号时，保护现有继续对局入口',()=>{
  const local=foreign(),remote=foreign()
  const occupied=local.scratch[0].game.id
  remote.scratch=[]
  remote.matches[0].id=occupied
  const m=planMerge(local,remote)
  assert.equal(m.matches.length,1)
  assert.notEqual(m.matches[0].id,occupied)
  const next=validate(combine(local,m))
  assert.equal(next.scratch[0].game.id,occupied)
  assert.equal(planMerge(next,remote).extra,0)
})
test('重载后存档 JSON 字段顺序变化时不重复导入',()=>{
  const local=foreign(),remote=foreign()
  const d=local.workspace.saved[0]
  local.workspace.saved=[{date:d.date,savedId:d.savedId,sample:false,art:d.art,name:d.name,format:d.format,series:d.series,cards:d.cards}]
  assert.equal(planMerge(local,remote).extra,0)
})

test('旧对局免决策字段可恢复，新记录拒绝非法或矛盾的候选项',()=>{
  const old=foreign()
  for(const step of old.matches[0].steps)delete step.trace
  assert.deepEqual(validate(old),old)
  const latest=foreign()
  assert.ok(latest.matches[0].steps[0].trace)
  for(const mutate of [
    (s:Step)=>s.trace!.top[0][1]=5,(s:Step)=>s.trace!.strategy='deep',
    (s:Step)=>s.trace!.top[1]=s.trace!.top[0],(s:Step)=>s.trace!.count--,
    (s:Step)=>s.trace!.reason='x'.repeat(501),(s:Step)=>s.trace!.top[0][4]+=1,
    (s:Step)=>s.trace!.top[0][2]=1e10,(s:Step)=>s.trace!.top[0][3]=500001
  ]){
    const incoming=structuredClone(latest)
    mutate(incoming.matches[0].steps[0])
    assert.throws(()=>validate(incoming),/决策记录/)
  }
})
