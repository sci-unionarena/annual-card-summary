import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {makeCatalog,displayId,validate} from '../src/cards.ts'
import {compilePool,install} from '../src/pools.ts'
import {tableText} from '../src/table.ts'
import {indexWork,relations} from '../src/model.ts'
import {themes,plansFor} from '../src/engines.ts'
import {linkChances,research} from '../src/research.ts'
import {raidNames} from '../src/synergy.ts'
import {jointProbability,probability} from '../src/analysis.ts'
const read=(key:string)=>JSON.parse(readFileSync(new URL('../public/data/'+key+'.json',import.meta.url),'utf8'))
const db=makeCatalog(read('cards'),read('works'))
const base=[
  ['队长',0,'',1000,'先锋'],['队长乙',1,'',2500,'先锋'],['队长乙',4,'',4000,'先锋'],
  ['观星台',1,'查看牌库顶 4 张，展示其中至多 1 张［特征：先锋］的角色卡并加入手牌。',1500,'后勤'],
  ['禁令',1,'令对方场上的〈队长〉退场。',1000,'后勤'],
  ['回声',2,'从己方场外回收 1 名费用不超过 2 的［特征：先锋］角色，不能选〈队长〉。',2000,'后勤'],
  ['飞翼',5,'突袭〈队长〉或〈队长乙〉后激活。',4500,'先锋'],
  ['飞翼',0,'',1000,'先锋'],
  ['北辰',2,'若己方场上有〈队长乙〉，则抽 1 张。',2500,'先锋'],
]
const cards=[...base,...Array.from({length:10},(_,i)=>['队员'+i,i%5,'',1000+500*(i%5),'后勤'])].map(([name,cost,effect,bp,traits],i)=>({作品:'星航',卡号:'T-'+i,卡名:name,费用:cost,效果:effect,颜色:'蓝',类型:'角色',BP:bp,特征:traits}))
const pool=compilePool(db,tableText(JSON.stringify(cards)))
const w=install(db,pool.groups[0])
const g=indexWork(w).groups
const targets=(n:number)=>g.get(w.cards.find(c=>c.sourceId==='T-'+n)!)!.flatMap(k=>k.targets.map(displayId)).sort()
test('局部同名、排除目标和对方点名不会走旧版关键词的联动捷径',()=>{
  assert.deepEqual(targets(4),[])
  assert.deepEqual(targets(5),['T-1','T-7','T-8'])
  assert.deepEqual(targets(8),['T-1','T-2'])
  const {pairs}=themes(w.cards,g)
  assert(!pairs.some(x=>x.from.name==='禁令'||x.from.name==='北辰'&&x.to.name==='队长'))
  assert(!relations(w,w.cards.find(c=>c.name==='回声')!).some(x=>x.target.name==='队长'))
})
test('点名的两个突袭底牌合并统计，不默认选择同名，卡号不重复',()=>{
  const from=w.cards.find(c=>c.sourceId==='T-6')!
  assert.deepEqual(raidNames(from),['队长','队长乙'])
  assert.deepEqual(targets(6),['T-0','T-1','T-2'])
  const rule=g.get(from)![0]
  const plans=plansFor(db,w)
  const p=plans.find(p=>p.deck?.cards[from.id])!
  assert.ok(p)
  const r=linkChances({...rule,targets:rule.targets.concat(rule.targets)},p)!
  const qty=rule.targets.reduce((n,c)=>n+(p.deck!.cards[c.id]||0),0)
  assert.equal(r.targetCopies,qty)
  assert.equal(r.joint,jointProbability(50,p.deck!.cards[from.id],qty))
  assert.deepEqual(raidNames(db.byId.get('ARK-1-007')!),['米莎','亚历克斯'])
  assert.deepEqual(raidNames({...from,effect:'对方不能突袭〈队长〉。'}),[])
  assert.deepEqual(raidNames({...from,effect:'抽 1 张牌。触发：突袭〈队长〉。',keywords:[]}),[])
})
test('每套完整建议对应合法主卡组，选牌原因、置换、概率与构筑份数一致',()=>{
  const data=research(db,w)
  const decks=plansFor(db,w)
  assert(data.plans.length)
  for(const [i,p] of data.plans.entries()){
    assert.ok(p.ready)
    assert.equal(p.slots.reduce((s,x)=>s+x.qty,0),50)
    assert.equal(p.after.core,p.themeCount)
    assert(p.after.score>=p.before.score)
    assert(p.slots.every(s=>s.reasons.length&&s.qty<=s.limit))
    assert(p.links.every(l=>!l.hit||l.hit===probability(49,l.searchCopies!,1,l.top!)))
    assert.deepEqual(validate(db,decks[i].deck!,true),[])
  }
  const search=w.cards.find(c=>c.name==='观星台')!
  const rule=g.get(search)![0]
  assert.equal(rule.rule!.top,4)
  const p=decks.find(d=>d.deck!.cards[search.id])!
  assert.ok(p)
  const r=linkChances(rule,p)!
  assert.equal(r.hit,probability(49,r.searchCopies!,1,4))
})
test('库存为零和主卡不足给出缺口，不会产生虚拟牌组',()=>{
  for(const amount of [0,1]){
    const b=compilePool(db,tableText('作品,卡号,卡名,费用,持有数量\n短缺,S,货物,0,'+amount))
    const result=research(db,install(db,b.groups[0]))
    assert.equal(result.capacity,amount)
    assert(result.plans.every(p=>!p.ready&&p.shortage===50-amount))
  }
})

test('不同发动牌共用同一组目标时按集合计算起手概率，明示名称包含才匹配长卡名',()=>{
  const ark=db.titles.get('ARK')!
  const list=research(db,ark)
  const b=list.plans.find(p=>p.ready&&p.common?.condition.includes('4500'))
  assert.ok(b?.ready&&b.common)
  assert.equal(b.common.joint,jointProbability(50,b.common.sourceCopies,b.common.targetCopies))
  assert.ok(b.common.sources.length>=2)
  assert.ok(b.common.targets.every(c=>{
    const t=db.byId.get(c.id)!
    return t.color==='蓝'&&t.ap===1&&t.bp===4500&&t.kind==='角色'
  }))
  const m=list.cards.find(c=>c.id==='ARK-2-030')!
  assert.ok(m.links.some(g=>g.targets.some(id=>db.byId.get(id)!.name==='斗士塔露拉')))
  const x=list.cards.find(c=>c.id==='ARK-2-017')!
  assert.ok(x.links.some(g=>g.targets.length>5))
  assert(x.links.every(g=>g.targets.every(id=>db.byId.get(id)!.name!=='凯尔希')))
})

test('已知卡只补充触发说明时保留限量图标，显式改类型仍然优先',()=>{
  const c=db.titles.get('ARK')!.cards.find(c=>c.trigger==='COLOR')!
  const load=(icon:string)=>compilePool(db,tableText('卡号,触发,触发说明\n'+c.id+','+icon+',抽 1 张牌。')).groups[0].items[0]
  assert.equal(load('').trigger,'COLOR')
  assert.equal(load('DRAW').trigger,'DRAW')
})
