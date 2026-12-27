import {test} from 'node:test'
import assert from 'node:assert/strict'
import {simulate} from '../src/coach.ts'
import {closingSet,drillStats,drillStep,freshDrill,type Question} from '../src/closingDrill.ts'
import type {Force,Token} from '../src/battle.ts'

const tokens:Token[]=Array.from({length:10},(_,i)=>({
  key:'k'+i,name:'u'+i,count:5,power:2+i%5,cost:2,color:'红',tags:[],skill:i%2?'支援':'部署'
}))
const force:Force={label:'甲',series:'测试',origin:'test',custom:true,tokens,
  recipe:Object.fromEntries(tokens.map(t=>[t.key,t.count]))}
const games=Array.from({length:6},(_,seed)=>simulate({
  v:1,sides:[force,force],seed,styles:['均衡','稳守'],trained:false,mode:'auto',first:1
},'id'+seed))
const sample=closingSet(games)
const best=(q:Question)=>q.solution.preferred.at(-1)!.a
const worst=(q:Question)=>q.solution.options.reduce((a,b)=>a.margin<b.margin?a:b)
const loss=(q:Question)=>q.solution.best-worst(q).margin

test('残局重练按本轮损失排序，已纠正的错题移出，首轮成绩和原局不变',()=>{
  const snapshot=JSON.stringify(games)
  const tasks=[...sample].sort((a,b)=>loss(a)-loss(b))
  const n=tasks.length
  assert(n>=3&&loss(tasks[0])<loss(tasks[n-1]))
  let state=freshDrill(tasks)
  for(const [i,q] of tasks.entries()){
    state=drillStep(tasks,state,i===0||i===n-1?worst(q).a:best(q))
    if(i<n-1)state=drillStep(tasks,state,'next')
  }
  assert.equal(state.firstHits,n-2)
  assert.equal(drillStats(tasks,state).done,true)
  state=drillStep(tasks,state,'retry')
  assert.deepEqual(state.queue.map(item=>item.task),[n-1,0])
  assert.equal(state.queue[0].previousLoss,loss(tasks[n-1]))
  assert.deepEqual(state.answers,[])
  assert.equal(state.at,0)
  assert.equal(drillStats(tasks,state).solved,n-2)
  state=drillStep(tasks,state,best(tasks[n-1]))
  assert.equal(drillStats(tasks,state).corrected,1)
  state=drillStep(tasks,state,'next')
  state=drillStep(tasks,state,worst(tasks[0]).a)
  state=drillStep(tasks,state,'retry')
  assert.deepEqual(state.queue.map(item=>item.task),[0])
  assert.equal(state.round,3)
  assert.equal(state.answers.length,0)
  state=drillStep(tasks,state,best(tasks[0]))
  assert.deepEqual(drillStats(tasks,state),{hits:1,misses:[],done:true,solved:n,corrected:2})
  assert.equal(state.firstHits,n-2)
  assert.equal(drillStep(tasks,state,'retry'),state)
  assert.deepEqual(drillStep(tasks,state,'reset'),freshDrill(tasks))
  assert.equal(JSON.stringify(games),snapshot)
})

test('并列最优都计为答对，拒绝跳题、重复作答、无效操作和中途重练',()=>{
  const tie=sample.find(q=>q.solution.preferred.length>1)!
  assert(tie)
  const tasks=[tie,sample.find(q=>q!==tie)!]
  const initial=freshDrill(tasks)
  assert.equal(drillStep(tasks,initial,'next'),initial)
  assert.equal(drillStep(tasks,initial,{token:999,lane:0}),initial)
  for(const option of tie.solution.preferred){
    const state=drillStep(tasks,initial,option.a)
    assert.equal(state.firstHits,1)
    assert.equal(drillStep(tasks,state,worst(tie).a),state)
    assert.equal(drillStats(tasks,state).done,false)
  }
  const wrong=drillStep(tasks,initial,worst(tie).a)
  assert.equal(drillStep(tasks,wrong,'retry'),wrong)
  const next=drillStep(tasks,wrong,'next')
  assert.equal(drillStep(tasks,next,'next'),next)
  const end=drillStep(tasks,next,best(tasks[1]))
  assert.equal(drillStep(tasks,end,'next'),end)
  assert.equal(initial.answers.length,0)
})
