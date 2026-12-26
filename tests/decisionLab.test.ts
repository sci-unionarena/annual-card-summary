import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PASS,ROUNDS,RULE,apply,begin,choices,instructions,legal,other,reconstruct,sameAction,scores,
  type Action,type Force,type RecordGame,type Setup,type Side,type Skill,type Step,type Token,
} from '../src/battle.ts'
import {lesson,rank,simulate} from '../src/coach.ts'
import {alternatives,compareDecision,simulationView} from '../src/decisionLab.ts'

const started=1_750_000_000_000
const id=started.toString(36)+'-abc123'
function setup(first:Side=0,seed=17):Setup{
  const skills=Object.keys(instructions) as Skill[]
  const tokens:Token[]=Array.from({length:25},(_,i)=>({
    key:'id'+i,name:'unit'+i,skill:skills[i%skills.length],cost:i%3+1,
    power:3+i%5,color:'全',tags:[i%2],count:2,
  }))
  const force:Force={label:'test',series:'suite',custom:true,origin:'TST',recipe:{},tokens}
  return {v:RULE,first,seed,mode:'auto',styles:['稳守','抢攻'],trained:true,
    sides:[force,structuredClone(force)]}
}
const record=(s=setup())=>simulate(s,id,[],started+1000)
const human=(a:Action):Step=>({...a,by:'human'})
const margin=(pair:number[],side:Side)=>pair[side]-pair[other(side)]

test('a standard AI replay reproduces the original game for a fork on either side',()=>{
  for(const first of [0,1] as const){
    const game=record(setup(first))
    const frames=reconstruct(game.setup,game.steps)
    for(const i of [0,1,Math.floor(game.steps.length/2),game.steps.length-1]){
      const b=frames[i].board
      const options=alternatives(game.setup,b,game.steps[i])
      if(!options.length)continue
      const run=compareDecision(game,i,options[0])
      assert.equal(run.actor,b.turn)
      assert.deepEqual(run.base.score,game.score)
      assert.deepEqual(run.base.rounds,frames.slice(i+1).flatMap(f=>f.result??[]))
      assert.equal(run.rounds.length,ROUNDS-b.round+1)
      assert.equal(run.rounds.at(-1)!.round,ROUNDS)
      assert.equal(run.delta,margin(run.variant.score,b.turn)-margin(game.score,b.turn))
      assert.equal(run.rounds.reduce((n,r)=>n+r.delta,0),run.delta)
      const max=Math.max(...run.rounds.map(r=>Math.abs(r.delta)))
      assert.equal(run.turning,max?run.rounds.find(r=>Math.abs(r.delta)===max):null)
    }
  }
})

test('changed draw timing is resolved normally on the identical starting decks',()=>{
  const s=setup()
  for(const token of s.sides[0].tokens)token.skill='侦察'
  const game=record(s)
  const result=compareDecision(game,0,PASS)
  let board=apply(s,begin(s),PASS).board
  assert.deepEqual(board,reconstruct(s,result.fork).at(-1)!.board)
  assert.equal(board.state[0].deck.length,45)
  assert.equal(apply(s,begin(s),game.steps[0]).board.state[0].deck.length,44)
  while(!board.over)board=apply(s,board,rank(s,board,[],false)[0].a).board
  assert.deepEqual(result.variant.score,scores(board))
  assert.deepEqual(result,compareDecision(game,0,PASS))
})

test('only other affordable actions are offered, including passing except for a forced pass',()=>{
  const s=setup()
  const game=record(s)
  const b=begin(s)
  const actions=alternatives(s,b,game.steps[0])
  assert.ok(actions.every(a=>legal(s,b,a)&&!sameAction(a,game.steps[0])))
  assert.ok(actions.some(a=>sameAction(a,PASS)))
  assert.equal(actions.length,choices(s,b).length-1)
  for(const i of [-1,0.5,game.steps.length])assert.throws(()=>compareDecision(game,i,PASS))
  for(const a of [game.steps[0],{token:9999,lane:0},{token:-1,lane:0}])
    assert.throws(()=>compareDecision(game,0,a))
  b.state[0].energy=0
  assert.deepEqual(alternatives(s,b,PASS),[])
})

test('fork copies only the previous steps and appends a clean manual action',()=>{
  const game=record()
  const first=game.steps[0]
  game.steps[0]={...first,by:'coach',proposed:PASS,note:'private'}
  const before=structuredClone(game)
  const option=alternatives(game.setup,apply(game.setup,begin(game.setup),first).board,game.steps[1])[0]
  const extra:Step={...option,by:'coach',trained:true,note:'ignored',proposed:game.steps[1]}
  const branch=compareDecision(game,1,extra)
  assert.deepEqual(branch.fork,[game.steps[0],human(option)])
  assert.equal(reconstruct(game.setup,branch.fork).length,3)
  branch.fork[0].note='changed'
  branch.fork[0].proposed!.lane=1
  assert.deepEqual(game,before)
})

test('AI projection hides seed, rival hand and both piles without changing standard decisions',()=>{
  const s=setup()
  const b=begin(s)
  const expected=rank(s,b,[],false)
  const forbid={get(){throw Error('private data read')}}
  Object.defineProperty(s,'seed',forbid)
  Object.defineProperty(s.sides[1],'tokens',forbid)
  Object.defineProperty(b.state[1],'hand',forbid)
  for(const field of b.state)Object.defineProperty(field,'deck',forbid)
  const {policy,board}=simulationView(s,b)
  assert.equal(policy.seed,0)
  assert.deepEqual(policy.sides[1].tokens,[])
  assert.deepEqual(board.state[1].hand,[])
  assert.ok(board.state.every(p=>p.deck.length===0))
  assert.deepEqual(rank(policy,board,[],false),expected)
})

test('a future suffix, its final score and later teaching are never consulted by the comparison',()=>{
  const game=record()
  const expected=compareDecision(game,0,PASS)
  const start=begin(game.setup)
  const late=lesson(game.setup,start,game.steps[0],PASS,'private',started)
  const forbid={get(){throw Error('future data read')}}
  Object.defineProperty(game.steps,1,forbid)
  Object.defineProperty(game,'score',forbid)
  Object.defineProperty(late,'position',forbid)
  assert.deepEqual(compareDecision(game,0,PASS,[late]),expected)
})

test('both branches use only available pre-game lessons when explicitly enabled',()=>{
  const game=record()
  const second=apply(game.setup,begin(game.setup),game.steps[0]).board
  const old=lesson(game.setup,second,game.steps[1],PASS,'private note',started-1)
  Object.defineProperty(old,'note',{get(){throw Error('private text read')}})
  const run=compareDecision(game,0,PASS,[old])
  assert.equal(run.lessonCount,1)
  const trained=simulate(game.setup,id,[old])
  assert.deepEqual(run.base.score,trained.score)
  assert.deepEqual(run.base.rounds,reconstruct(game.setup,trained.steps).flatMap(f=>f.result??[]))
  assert.equal(compareDecision({...game,id:'legacy'},0,PASS,[old]).lessonCount,0)
  game.setup.trained=false
  assert.equal(compareDecision(game,0,PASS,[old]).lessonCount,0)
})

test('terminal and resumable replacements differ even on the last recorded step',()=>{
  const s=setup()
  const steps=Array.from({length:ROUNDS*2},()=>human(PASS))
  const final=steps.length-1
  const frame=reconstruct(s,steps.slice(0,final)).at(-1)!
  const card=choices(s,frame.board)[0]
  const game:RecordGame={setup:s,steps,id,date:started+2000,score:[0,0]}
  const active=compareDecision(game,final,card)
  assert.equal(active.variant.terminal,false)
  const changed={...game,steps:[...active.fork,human(PASS)]}
  const b=reconstruct(s,active.fork).at(-1)!.board
  const second=choices(s,b)[0]
  const done=compareDecision(changed,final+1,second)
  assert.equal(done.variant.terminal,true)
  assert.equal(reconstruct(s,done.fork).at(-1)!.board.over,true)
  assert.equal(done.rounds.length,1)
})
