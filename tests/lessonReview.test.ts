import assert from 'node:assert/strict'
import {test} from 'node:test'
import {begin,other,reconstruct,sameAction,type Force,type Setup,type Token} from '../src/battle.ts'
import {decide,lesson,simulate} from '../src/coach.ts'
import {reviewLessons} from '../src/lessonReview.ts'

function scenario(thinking=false,trained=false):Setup{
  const skills=['侦察','补给','压制','驻留','连携','支援','突进','强化'] as const
  const tokens:Token[]=Array.from({length:25},(_,i)=>({key:'k'+i,name:'u'+i,power:3+i%4,cost:1+i%3,
    skill:skills[i%8],count:2,tags:[i%3],color:'红'}))
  const force:Force={label:'测试',series:'练习',origin:'test',custom:true,tokens,
    recipe:Object.fromEntries(tokens.map(t=>[t.key,t.count]))}
  return {v:1,seed:6,mode:'auto',trained,thinking,first:1,sides:[force,force],styles:['均衡','稳守']}
}

test('同局面以最新指导为准，排除一条时能找回旧选择，重复指导不冒充关键证据',()=>{
  const s=scenario(),b=begin(s)
  const [a,c,d]=decide(s,b)
  const one=lesson(s,b,a.a,c.a,'先前'),two=lesson(s,b,a.a,d.a,'最新')
  const snap=structuredClone([s,b,one,two])
  const report=reviewLessons(s,b,[two,one])
  assert.equal(report.hit,'exact')
  assert.equal(report.changed,true)
  assert.equal(report.exact,two)
  assert.deepEqual(report.before,a)
  assert.deepEqual(report.after.a,d.a)
  const [trial]=[...report.trials()]
  assert.equal(trial.changed,true)
  assert.equal(trial.lesson,two)
  assert.deepEqual(trial.without.a,c.a)
  const duplicate=reviewLessons(s,b,[two,two])
  assert.deepEqual([...duplicate.trials()].map(t=>t.changed),[false])
  const original=lesson(s,b,c.a,a.a)
  const same=reviewLessons({...s,trained:true},b,[original])
  assert.equal(same.changed,false)
  assert.equal(same.hit,'exact')
  assert.deepEqual([s,b,one,two],snap)
})

test('当前指导只取最近 180 条，无关指导不报命中，旧记录和终局边界明确',()=>{
  const s=scenario(true,true),b=begin(s),[a,c]=decide(s,b)
  const match=lesson(s,b,a.a,c.a)
  const otherCase={...match,position:'x',round:6}
  const limited=reviewLessons(s,b,[...Array(180).fill(otherCase),match])
  assert.equal(limited.count,180)
  assert.equal(limited.hit,'none')
  assert.equal(limited.changed,false)
  const empty=reviewLessons(s,b,[])
  assert.equal(empty.trialCount,0)
  assert.deepEqual(empty.before,empty.after)
  const stale=reviewLessons(s,b,[{...match,after:{...match.after,id:'removed'}}])
  assert.equal(stale.hit,'unavailable')
  assert.equal(stale.affected,0)
  assert.throws(()=>reviewLessons(s,{...b,over:true},[]),/行动前/)
})

test('相似指导用同一策略逐条排除，直接重算结果与报告一致',()=>{
  const s=scenario(false,true)
  const b=begin(s)
  const [a,c,d]=decide(s,b)
  const examples=[lesson(s,b,a.a,c.a),lesson(s,b,d.a,c.a)]
  const board=structuredClone(b)
  board.state[board.turn].score++
  const row=reviewLessons(s,board,examples)
  assert.equal(row.hit,'similar')
  assert.deepEqual(row.before,decide({...s,trained:false},board)[0])
  assert.deepEqual(row.after,decide(s,board,examples)[0])
  assert.equal(row.changed,!sameAction(row.before.a,row.after.a))
  const trials=[...row.trials()]
  assert.equal(trials.length,2)
  for(const trial of trials){
    const actual=decide(s,board,examples.filter((_,i)=>i!==trial.index))[0]
    assert.deepEqual(trial.without,actual)
    assert.equal(trial.changed,!sameAction(actual.a,row.after.a))
  }
})

test('标准和深思对照只使用行动方可见信息，抽样保留公开出牌，双方均可核对',()=>{
  const original=scenario()
  const g=simulate(original,'test')
  const frames=reconstruct(original,g.steps)
  for(const thinking of [false,true])for(const pos of [0,1,12,13]){
    const s=scenario(thinking),b=structuredClone(frames[pos].board)
    const [before,alt]=decide(s,b)
    assert(alt)
    const examples=[lesson(s,b,before.a,alt.a)]
    const after=decide({...s,trained:true},b,examples)[0]
    const deny=()=>{throw Error('读取隐藏值')}
    Object.defineProperty(s,'seed',{get:deny})
    for(const field of b.state)Object.defineProperty(field,'deck',{get:deny})
    Object.defineProperty(b.state[other(b.turn)],'hand',{get:deny})
    if(!thinking)Object.defineProperty(s.sides,other(b.turn),{get:deny})
    const row=reviewLessons(s,b,examples)
    assert.deepEqual(row.before,before)
    assert.deepEqual(row.after,after)
    assert.deepEqual([...row.trials()][0].without,before)
  }
})
