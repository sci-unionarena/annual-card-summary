import {test} from 'node:test'
import assert from 'node:assert/strict'
import {begin,apply,choices,legal,other,sameAction,reconstruct,scores,ROUNDS,type Setup,type Force,type RecordGame,type Token} from '../src/battle.ts'
import {decide,lesson,simulate} from '../src/coach.ts'
import {pairSummary,pairedMatches} from '../src/paired.ts'
import {verifyTrace,reviewStep} from '../src/decisionReview.ts'
import {closingSet,closingQuestion,solveClosing} from '../src/closingDrill.ts'
import {tacticalRank} from '../src/tactical.ts'

function setup(deep=false):Setup{
  const skills=['侦察','补给','驻留','压制','连携','支援','强化','守备'] as const
  const tokens:Token[]=Array.from({length:25},(_,i)=>({key:'q'+i,name:'unit'+i,count:2,power:3+i%4,cost:1+i%3,color:'红',tags:[i%3],skill:skills[i%8]}))
  const a:Force={label:'甲',series:'测试',origin:'L',custom:true,tokens,recipe:Object.fromEntries(tokens.map(t=>[t.key,t.count]))}
  return {v:1,sides:[a,{...a,label:'乙'}],seed:0xffffffff,styles:['均衡','稳守'],trained:true,mode:'auto',first:1,thinking:deep,batch:'batch'}
}
function run(n=4){
  let i=0
  const games:RecordGame[]=[]
  return pairedMatches(setup(),n,[],{id:()=>String(i++),stopped:()=>false,publish:async list=>{games.push(...list)}}).then(()=>games)
}
test('每个种子严格配对，支持跨零回绕和乱序筛选，缺局或重复不冒充完整配对',async()=>{
  const games=await run()
  const [a,b,c,d]=games
  assert.deepEqual(games.map(g=>g.setup.seed),[0xffffffff,0xffffffff,0,0])
  assert.deepEqual(games.map(g=>g.setup.first),[0,1,0,1])
  for(const [x,y] of [[a,b],[c,d]])assert.deepEqual(begin(x.setup).state,begin(y.setup).state)
  const p=pairSummary([d,b,c,a])!
  assert.equal(p.size,2)
  assert.equal(p.ignored,0)
  assert.equal(p.a+p.tie+p.b,2)
  assert.equal(p.mean,games.reduce((s,g)=>s+g.score[0]-g.score[1],0)/4)
  assert.equal(pairSummary([a,b,c])!.ignored,1)
  assert.equal(pairSummary([a,b,b,c,d])!.ignored,3)
  assert.equal(pairSummary([a,a])!.size,0)
  assert.equal(pairSummary([a,{...b,setup:{...b.setup,thinking:true}}]),null)
  assert.equal(pairSummary([{...a,setup:{...a.setup,batch:'league-secret'}}]),null)
})
test('中断发生于第二组中途时只保存第一整组',async()=>{
  let t=0,generated=0,stopped=false
  const games:RecordGame[]=[]
  const finished=await pairedMatches(setup(),10,[],{
    id:()=>String(++generated),stopped:()=>stopped,now:()=>t+=20,
    yieldUI:async()=>{if(generated===4)stopped=true},publish:async pair=>{games.push(...pair)}
  })
  assert.equal(finished,2)
  assert.equal(games.length,2)
  assert.equal(generated,4)
  await assert.rejects(run(3))
})
test('新记录每步可核验，历史重算不会读取新指导，两种策略实际生效',async()=>{
  for(const thinking of [false,true]){
    const s=setup(thinking),g=simulate(s,'game'),frames=reconstruct(s,g.steps)
    const played=[[],[]] as number[][]
    for(const [i,step] of g.steps.entries()){
      const b=frames[i].board
      assert.equal(verifyTrace(s,b,step),true)
      const analysis=reviewStep(s,b,step)
      assert(analysis.saved)
      assert(analysis.candidates[0].same)
      assert.equal(analysis.log.count,choices(s,b).length)
      assert.equal(analysis.log.strategy,thinking?'deep':'standard')
      assert.equal(analysis.actual.diff,analysis.candidates[0].change)
      assert.equal(analysis.log.reason,decide(s,b)[0].reason)
      for(const f of [0,1] as const){
        const p=b.state[f]
        assert.deepEqual([...(p.priorPlays??[]),...p.recent,...p.played],played[f])
      }
      if(step.token>=0)played[b.turn].push(step.token)
    }
    const legacy={...g.steps[0],trace:undefined}
    assert.equal(reviewStep(s,frames[0].board,legacy).saved,false)
    assert.equal(reviewStep(s,frames[0].board,legacy).log.strategy,'standard')
    assert.deepEqual(g.score,scores(frames.at(-1)!.board))
  }
})
test('深思对照与整局决策一致，保留纠正优先，历史出牌无需对手手牌和牌序',async()=>{
  const s=setup(true),start=begin(s)
  const [first,second]=tacticalRank(s,start)
  const lessons=[lesson(s,start,first.a,second.a,'保留前排')]
  const g=simulate(s,'deep',lessons)
  assert(sameAction(g.steps[0],second.a))
  assert.equal(g.steps[0].trace!.top[0][3],500000)
  const b=reconstruct(s,g.steps).find(f=>f.board.round===ROUNDS)!.board
  const result=decide(s,b,lessons)
  const deny=()=>{throw Error('读取了隐藏信息')}
  for(const f of b.state)Object.defineProperty(f,'deck',{get:deny})
  Object.defineProperty(b.state[other(b.turn)],'hand',{get:deny})
  assert.deepEqual(decide(s,b,lessons),result)
  const records:RecordGame[]=[]
  await pairedMatches(s,2,lessons,{id:()=>String(records.length),stopped:()=>false,publish:async games=>{records.push(...games)}})
  const sameStart=records.find(x=>x.setup.first===s.first)!
  assert.deepEqual(sameStart.steps,g.steps)
  assert.deepEqual(sameStart.score,g.score)
})

test('残局逐项实算，允许并列最优，排除无差异、只有结束和未到终局的选择',()=>{
  const games:RecordGame[]=[]
  let solved=0,ties=0
  for(let seed=0;seed<30;seed++){
    const s={...setup(),seed},g=simulate(s,'g'+seed)
    games.push(g)
    const frames=reconstruct(s,g.steps)
    assert.equal(solveClosing(s,frames[0].board),null)
    assert.equal(solveClosing(s,frames.at(-1)!.board),null)
    assert.equal(closingQuestion({...g,steps:g.steps.slice(0,-1)}),null)
    const b=frames.at(-2)!.board,t=b.turn,rival=other(t)
    const q=closingQuestion(g)
    const all=choices(s,b)
    const margins=all.map(a=>{
      const frame=apply(s,b,a)
      assert(frame.board.over)
      const scores=frame.result!.totals
      return scores[t]-scores[rival]
    })
    if(new Set(margins).size===1){
      assert.equal(q,null)
      continue
    }
    assert(q)
    const {solution:x}=q
    assert.equal(x.best,Math.max(...margins))
    assert.deepEqual(x.preferred.map(o=>o.a),all.filter((_,i)=>margins[i]===x.best))
    assert.deepEqual(x.options.map(o=>o.margin),margins)
    assert.equal(q.original.margin,g.score[t]-g.score[rival])
    assert.equal(x.actor,b.turn)
    for(const o of x.options){
      assert.equal(o.lanesWon.reduce((n,k)=>n+k,b.state[t].score-b.state[rival].score),o.margin)
    }
    if(x.preferred.length>1)ties++
    solved++
    const noHand=structuredClone(b)
    noHand.state[t].hand=[]
    assert.equal(solveClosing(s,noHand),null)
    const deny=()=>{throw Error('读取了隐藏信息')}
    for(const field of b.state)Object.defineProperty(field,'deck',{get:deny})
    Object.defineProperty(b.state[rival],'hand',{get:deny})
    const enemy=s.sides[rival]
    Object.defineProperty(s.sides,rival,{get:deny,configurable:true})
    assert.deepEqual(solveClosing(s,b)!.options,x.options)
    Object.defineProperty(s.sides,rival,{value:enemy,configurable:true})
  }
  assert(solved>12&&ties>0)
  assert.equal(closingSet(games).length,12)
  const q=closingSet(games,1)[0]
  assert.equal(closingSet([q.game,q.game]).length,1)
  assert.equal(closingSet([...Array(120).fill({...q.game,steps:[]}),q.game]).length,0)
})
