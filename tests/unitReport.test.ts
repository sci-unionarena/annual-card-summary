import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apply,begin,choices,legal,PASS,reconstruct,RULE,scores,
  type Action,type Board,type Force,type RecordGame,type Setup,type Skill,type Step,type Token,
} from '../src/battle.ts'
import {analyzeUnits,findUnits,unitAccumulator} from '../src/unitReport.ts'

function force(origin:string,counts=[50],ability:Skill='部署'):Force{
  const tokens:Token[]=counts.map((count,i)=>({
    key:origin+'-1-'+String(i).padStart(3,'0'),name:'导入的原名',cost:1,power:2,
    color:'蓝',skill:ability,count,tags:[i%2],
  }))
  return {origin,series:'自建',label:'同名构筑',custom:true,tokens,recipe:Object.fromEntries(tokens.map(t=>[t.key,t.count]))}
}
function fixture(a=force('X'),b=force('Y')):Setup{
  return {sides:[a,b],mode:'auto',styles:['均衡','均衡'],seed:42,v:RULE,first:0,trained:false}
}
function game(setup:Setup,move:(b:Board)=>Action=()=>PASS,date=5):RecordGame{
  let b=begin(setup)
  const steps:Step[]=[]
  while(!b.over){
    const step:Step={by:'ai',...move(b)}
    steps.push(step)
    b=apply(setup,b,step).board
  }
  return {id:String(date),setup,date,steps,score:scores(b)}
}

test('同卡多份分开计算上手张数和出场局数，回放指向出牌前局面',()=>{
  const s=fixture()
  const g=game(s,b=>b.turn?PASS:{token:0,lane:b.focus})
  const result=analyzeUnits([g])
  const unit=result.decks[0].units.get('X-1-000')!
  assert.equal(unit.copies,50)
  assert.equal(unit.opening,1)
  assert.equal(unit.seen.n,1)
  assert.equal(unit.plays,12)
  assert.equal(unit.left,3)
  assert.deepEqual(unit.played,{n:1,wins:1,draws:0,losses:0})
  assert.equal(unit.held.n,0)
  assert.equal(unit.affordableHeld,0)
  assert.equal(unit.name,'蓝·哨兵 01')
  assert.equal(unit.best?.swing,2)
  const play=unit.best!
  const b=reconstruct(s,g.steps)[play.at].board
  assert.equal(b.turn,play.side)
  assert.equal(b.round,play.round)
  assert.ok(legal(s,b,g.steps[play.at]))
  const other=result.decks[1].units.get('Y-1-000')!
  assert.equal(other.held.losses,1)
  assert.equal(other.held.n,1)
  assert.equal(other.left,5)
  assert.equal(other.unused?.affordable,true)
  assert.equal(other.affordableHeld,1)
  assert.equal(other.unused?.round,6)
  assert.equal(other.best,null)
})

test('补给和侦察取到的最后一张也算上手，没有决策窗口时不算可打',()=>{
  for(const skill of ['补给','侦察'] as const){
    const a=force('X',Array(50).fill(1),skill)
    const s=fixture(a)
    const g=game(s,b=>b.round===6&&b.turn===0?{token:b.state[0].hand[0],lane:1}:PASS)
    const end=reconstruct(s,g.steps).at(-1)!.board
    const finalDraw=a.tokens[end.state[0].hand.at(-1)!]
    const {decks}=analyzeUnits([g])
    const r=decks[0].units.get(finalDraw.key)!
    assert.equal(r.seen.n,1)
    assert.equal(r.held.n,1)
    assert.equal(r.affordableHeld,0)
    assert.equal(r.unused?.affordable,false)
    assert.equal(r.unused?.at,g.steps.length)
    const units=[...decks[0].units.values()]
    assert.equal(units.filter(x=>x.opening).length,5)
    assert.equal(units.filter(x=>x.seen.n).length,7)
    assert.equal(units.filter(x=>x.missed.n).length,43)
  }
})

test('轮末行动按结算前战力算本轮即时分差，读取双方相反视角',()=>{
  const s=fixture()
  s.sides[1].tokens[0].power=6
  const g=game(s,b=>{
    if(b.round>1)return PASS
    if(b.turn===0)return b.state[0].spent?PASS:{token:0,lane:b.focus}
    return {token:0,lane:b.state[1].spent?b.focus:(b.focus+1)%3}
  })
  const held=analyzeUnits([g]).decks[1].units.get('Y-1-000')!
  assert.equal(held.best?.swing,4)
  assert.equal(held.best?.at,3)
  assert.equal(held.best?.side,1)
  assert.equal(held.played.wins,1)
})

test('构筑按完整映射区分，忽略重命名、顺序和同一组特征的局部编号',()=>{
  const a=force('X',[12,18,20])
  const b=structuredClone(a)
  b.label='改名'
  b.tokens.reverse()
  for(const t of b.tokens)t.tags=[t.tags[0]+4]
  const g=game(fixture(a,b))
  const merged=analyzeUnits([g])
  assert.equal(merged.decks.length,1)
  const row=merged.decks[0]
  assert.equal(row.total.n,2)
  assert.equal(row.games,1)
  assert.equal(row.mirrors,1)
  assert.equal(row.total.draws,2)
  assert.equal(row.seeds.size,1)
  for(const edit of [
    (f:Force)=>{f.tokens[0].power++},
    (f:Force)=>{f.tokens[0].skill='驻留'},
    (f:Force)=>{f.tokens[0].tags=[10]},
    (f:Force)=>{f.recipe.ap=1},
  ]){
    const c=structuredClone(b);edit(c)
    assert.equal(analyzeUnits([game(fixture(a,c))]).decks.length,2)
  }
  assert.equal(analyzeUnits([game(fixture(a,force('X',[13,17,20])))]).decks.length,2)
})

test('丢弃不能完整重放的记录，重复筛选不会污染原记录或统计',()=>{
  const g=game(fixture())
  const badCount=structuredClone(g);badCount.setup.sides[0].tokens[0].count=49
  const badKey=game(fixture(force('X',[25,25])))
  badKey.setup.sides[0].tokens[1].key=badKey.setup.sides[0].tokens[0].key
  const damaged:RecordGame[]=[
    {...g,steps:g.steps.slice(1)},{...g,score:[8,9]},
    {...g,steps:[{token:99,lane:1,by:'ai'},...g.steps]},
    badCount,badKey,
  ]
  const before=structuredClone(g)
  const result=analyzeUnits([...damaged,g])
  assert.equal(result.skipped,damaged.length)
  assert.ok(result.decks.every(d=>d.total.n===1))
  assert.deepEqual(g,before)
  assert.deepEqual(analyzeUnits([]),{decks:[],skipped:0})
  assert.equal(analyzeUnits([g]).skipped,0)
})

test('卡号、匿名代号、技能及导入卡号均可检索，搜索与排序不改变原统计',()=>{
  const g=game(fixture(force('X',[12,18,20])))
  const row=analyzeUnits([g]).decks[0]
  const before=[...row.units.keys()]
  assert.equal(findUnits(row,'x1001','卡号')[0].key,'X-1-001')
  assert.equal(findUnits(row,'先锋','出场最多').length,0)
  assert.equal(findUnits(row,'蓝·哨兵 02','上手最多')[0].key,'X-1-001')
  assert.equal(findUnits(row,'部署','持有未用最多').length,3)
  assert.equal(findUnits(row,'导入的原名','卡号').length,0)
  assert.equal(findUnits(row,'abc-5','卡号',k=>k.endsWith('000')?'ABC5':k)[0].key,'X-1-000')
  assert.deepEqual([...row.units.keys()],before)
})

test('长记录逐批累加与单次统计一致，分母包含未上手和镜像双方',()=>{
  const s=fixture(force('X',Array(50).fill(1)),force('X',Array(50).fill(1)))
  const games=Array.from({length:80},(_,i)=>{
    const setup={...s,seed:i%40}
    return game(setup,b=>choices(setup,b)[0],i)
  })
  const run=unitAccumulator()
  games.slice(0,17).forEach(run.append)
  games.slice(17).forEach(run.append)
  const result=run.finish()
  assert.deepEqual(result,analyzeUnits(games))
  const row=result.decks[0]
  assert.equal(row.games,80)
  assert.equal(row.mirrors,80)
  assert.equal(row.total.n,160)
  assert.equal(row.seeds.size,40)
  for(const u of row.units.values()){
    assert.equal(u.seen.n+u.missed.n,160)
    assert.equal(u.held.n+u.played.n,u.seen.n)
    assert.equal(u.seen.wins,u.held.wins+u.played.wins)
    assert.ok(u.affordableHeld<=u.held.n)
  }
})

test('检索后立即弃置算上手并定位到结算步骤，从牌库直接移出的余牌不算上手',()=>{
  const s=fixture(force('X',Array(50).fill(1)))
  const {tokens}=s.sides[0]
  const {hand,deck}=begin(s).state[0]
  const source=hand[0],target=deck[0]
  tokens[target].cost=6
  tokens[source].fx=[{op:'search',n:3,take:1,rest:'discard',onHit:1,ids:[target]}]
  const g=game(s,b=>!b.turn&&b.round===1&&!b.state[0].spent?{token:source,lane:0}:PASS)
  const frames=reconstruct(s,g.steps)
  assert.deepEqual(frames.at(-1)!.board.state[0].discard,[target])
  assert.deepEqual(frames.at(-1)!.board.state[0].out,deck.slice(1,3))
  const report=analyzeUnits([g]).decks[0]
  const unit=(i:number)=>report.units.get(tokens[i].key)!
  const held=unit(target)
  assert.equal(held.seen.n,1)
  assert.equal(held.held.n,1)
  assert.equal(held.discarded,1)
  assert.equal(held.left,0)
  assert.equal(held.affordableHeld,0)
  assert.equal(held.unused?.at,1)
  assert.equal(held.unused?.discarded,true)
  assert.equal(frames[held.unused!.at].effects?.at(-1)?.op,'discard')
  for(const i of deck.slice(1,3))assert.equal(unit(i).missed.n,1)
  assert.equal(findUnits(report,'检索','卡号')[0].key,tokens[source].key)
  assert.equal([...report.units.values()].reduce((n,u)=>n+u.plays+u.left+u.discarded,0),7)
})

test('构筑签名保留效果目标，按卡号归一化排序且与旧基础技能快照分开',()=>{
  const a=force('X',[12,18,20])
  a.tokens[0].fx=[{op:'link',n:3,ids:[2]}]
  const b=structuredClone(a)
  b.tokens.reverse()
  b.tokens[2].fx=[{op:'link',n:3,ids:[0]}]
  assert.equal(analyzeUnits([game(fixture(a,b))]).decks.length,1)
  b.tokens[2].fx=[{op:'link',n:3,ids:[1]}]
  assert.equal(analyzeUnits([game(fixture(a,b))]).decks.length,2)
  delete b.tokens[2].fx
  assert.equal(analyzeUnits([game(fixture(a,b))]).decks.length,2)
})
