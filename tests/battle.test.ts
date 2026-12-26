import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RULE, ROUNDS, PASS, instructions, lanes, seats, begin, choices, legal, apply, place,
  sameAction, actionKey, earned, reconstruct, resultOf, scores, toForce,
  type Setup, type Token, type Skill, type Board, type Force, type Side,
} from '../src/battle.ts'
import {rank, lesson, simulate} from '../src/coach.ts'
import {makeCatalog, emptyDeck} from '../src/cards.ts'
import {compilePool, install} from '../src/pools.ts'
import {analyze} from '../src/engines.ts'
import {sampleRows} from '../src/sample.ts'

const skills=Object.keys(instructions) as Skill[]
const fixture=(seed=42,first:Side=0):Setup=>{
  const tokens:Token[]=Array.from({length:50},(_,i)=>({
    key:'x'+i,name:'unit '+i,power:3,cost:2,skill:skills[i%skills.length],
    color:'全',count:1,tags:[i%2],
  }))
  const army:Force={label:'test',series:'fixture',origin:'suite',custom:true,tokens,recipe:{}}
  return {v:RULE,sides:[army,structuredClone(army)],first,seed,mode:'auto',trained:true,styles:['均衡','均衡']}
}
const at=(token:number,lane=1)=>({token,lane})
function play(skill:Skill,prepare?:(b:Board,s:Setup)=>void){
  const s=fixture(),b=begin(s)
  const i=skills.indexOf(skill)
  b.state[0].hand=[i]
  prepare?.(b,s)
  const snapshot=structuredClone(b)
  const result=apply(s,b,at(i))
  assert.deepEqual(b,snapshot,'state transitions must not mutate historical boards')
  return result.board.state
}

test('opening shuffle is stable for the replay version and contains each physical card exactly once',()=>{
  const s=fixture(),b=begin(s)
  assert.deepEqual(b,begin(s))
  assert.deepEqual(b.state[0].hand,[35,47,43,10,38])
  assert.deepEqual(b.state[1].hand,[48,19,34,9,23])
  assert.notDeepEqual(begin(fixture(43)).state[0].hand,b.state[0].hand)
  assert.deepEqual(begin({...s,first:1}),{...b,turn:1})
  for(const field of b.state){
    assert.equal(field.energy,4)
    assert.equal(field.deck.length,45)
    assert.deepEqual([...field.hand,...field.deck].sort((a,b)=>a-b),Array.from({length:50},(_,i)=>i))
  }
})

test('only affordable hand cards can be played and duplicate copies give one choice per lane',()=>{
  const s=fixture(),b=begin(s)
  b.state[0].hand=[2,2,3]
  s.sides[0].tokens[3].cost=5
  assert.deepEqual(choices(s,b),[...lanes.map(i=>at(2,i)),PASS])
  for(const a of [at(3),at(4),at(2,-1),at(2,3),at(2,1.5),at(-1),at(NaN,0)]){
    assert.equal(legal(s,b,a),false)
    assert.throws(()=>apply(s,b,a))
  }
  const one=apply(s,b,at(2)).board
  assert.equal(one.turn,1)
  assert.deepEqual(one.state[0].hand,[2,3])
  assert.equal(one.state[0].energy,2)
  const two=apply(s,one,PASS).board
  assert.equal(two.turn,0)
  assert.equal(two.state[1].spent,2)
  const done=apply(s,two,at(2))
  assert.equal(done.board.round,2)
  assert.equal(done.board.turn,1)
  assert.equal(done.board.state[0].hand.length,5)
  assert.equal(done.board.state[0].energy,5)
  assert.deepEqual(done.board.state[0].recent,[2,2])
})

test('focus rotates, ties do not score and six resolved rounds terminate the game',()=>{
  assert.equal(earned([3,4,1],[2,4,0],1),2)
  assert.equal(earned([3,4,1],[2,4,0],2),3)
  assert.equal(resultOf([9,9]),-1)
  assert.equal(resultOf([10,9]),0)
  assert.equal(resultOf([9,10]),1)
  const s=fixture(1,1)
  let b=begin(s)
  for(let round=1;round<=ROUNDS;round++){
    assert.equal(b.round,round)
    assert.equal(b.turn,round%2)
    assert.equal(b.focus,round%3)
    assert.equal(b.state[0].energy,3+round)
    b.state[0].power=[3,3,3]
    b=apply(s,b,PASS).board
    const f=apply(s,b,PASS)
    assert.deepEqual(f.result?.award,[4,0])
    assert.deepEqual(f.result?.totals,[4*round,0])
    assert.deepEqual(f.result?.power,[[3,3,3],[0,0,0]])
    b=f.board
    if(round<ROUNDS)assert.deepEqual(b.state[0].power,[0,0,0])
  }
  assert.equal(b.over,true)
  assert.deepEqual(scores(b),[24,0])
  assert.deepEqual(choices(s,b),[])
  assert.deepEqual(rank(s,b),[])
  assert.throws(()=>apply(s,b,PASS))
})

test('tactical effects change only their stated lanes and conditions',()=>{
  assert.deepEqual(play('部署')[0].power,[0,3,0])
  assert.deepEqual(play('支援')[0].power,[1,3,1])
  assert.deepEqual(play('突进')[0].power,[0,3,0])
  assert.deepEqual(play('突进',b=>{b.state[1].power[1]=1})[0].power,[0,5,0])
  assert.deepEqual(play('强化')[0].power,[0,3,0])
  assert.deepEqual(play('强化',b=>{b.state[0].power[1]=1})[0].power,[0,6,0])
  for(const n of [0,1,2,3,12]){
    const [,q]=play('压制',b=>{b.state[1].power=[2,n,3]})
    assert.deepEqual(q.power,[2,Math.max(0,n-2),3])
  }
  assert.equal(play('充能')[0].energy,4)
  const tag=skills.indexOf('连携')%2
  assert.equal(play('连携')[0].power[1],3)
  for(const prop of ['played','recent'] as const){
    assert.equal(play('连携',b=>{b.state[0][prop]=[tag]})[0].power[1],6)
    assert.equal(play('连携',b=>{b.state[0][prop]=[1-tag]})[0].power[1],3)
  }
})

test('supply draws the top card and scouting only examines the top three',()=>{
  const prepare=(b:Board,s:Setup)=>{
    b.state[0].deck=[12,13,14,15]
    ;[4,3,3,1].forEach((cost,i)=>s.sides[0].tokens[12+i].cost=cost)
  }
  const [supply]=play('补给',prepare)
  assert.deepEqual(supply.hand,[12])
  assert.deepEqual(supply.deck,[13,14,15])
  const [scout]=play('侦察',prepare)
  assert.deepEqual(scout.hand,[13])
  assert.deepEqual(scout.deck,[12,14,15])
  assert.deepEqual(play('侦察',b=>{b.state[0].deck=[]})[0].hand,[])
  const s=fixture(),b=begin(s),i=skills.indexOf('侦察')
  b.state[0].hand=[i]
  const [hypothetical]=place(s,0,b.state[0],b.state[1],at(i),false)
  assert.deepEqual(hypothetical.hand,[])
  assert.deepEqual(hypothetical.deck,b.state[0].deck)
})

test('guard and relay carry over exactly one round, including extra energy',()=>{
  const s=fixture(),b=begin(s)
  const [guard,relay]=['守备','驻留'].map(k=>skills.indexOf(k as Skill))
  b.state[0].hand=[guard,relay]
  const end=[at(guard),PASS,at(relay)].reduce((board,a)=>apply(s,board,a).board,b)
  assert.deepEqual(end.state[0].power,[0,5,0])
  assert.equal(end.state[0].battery,0)
  assert.equal(end.state[0].energy,6)
  const next=apply(s,apply(s,end,PASS).board,PASS).board
  assert.equal(next.state[0].energy,6)
  assert.deepEqual(next.state[0].power,[0,0,0])
  assert.deepEqual(next.state[0].recent,[])
})

test('recommendations, including coaching, are invariant to both hidden deck orders and opponent hand',()=>{
  for(const first of seats){
    const s=fixture(41,first),b=begin(s)
    b.state[first].hand=[...['补给','侦察','支援','充能','连携'].map(k=>skills.indexOf(k as Skill))]
    const options=rank(s,b)
    const edited=lesson(s,b,options[0].a,options[1].a)
    const other=structuredClone(b)
    other.state[1-first].hand=[0,1,2,3,4]
    for(const f of other.state)f.deck.reverse()
    assert.deepEqual(rank(s,other),options)
    assert.deepEqual(rank(s,other,[edited]),rank(s,b,[edited]))
    assert(options[0].reason)
    assert.deepEqual(options.map(item=>actionKey(item.a)).sort(),choices(s,b).map(actionKey).sort())
  }
})

test('a correction is learned by position, disabled on request and bounded outside that position',()=>{
  const s=fixture(),b=begin(s)
  const [best,next]=rank(s,b)
  const sample=lesson(s,b,best.a,next.a,'  测试  ',1)
  assert.equal(sample.note,'测试')
  assert.equal(sample.date,1)
  const shuffled=structuredClone(b)
  shuffled.state[0].hand.reverse()
  const preferred=rank(s,shuffled,[sample])[0]
  assert.equal(preferred.exact,true)
  assert(sameAction(preferred.a,next.a))
  assert.deepEqual(rank({...s,trained:false},b,[sample]),rank(s,b))
  const stop=lesson(s,b,best.a,PASS,'',2)
  assert(sameAction(rank(s,b,[stop,sample])[0].a,PASS))
  const different=structuredClone(b)
  different.state[0].score=1
  const similar=rank(s,different,Array(250).fill(sample))
  assert(similar.every(m=>!m.exact&&Math.abs(m.bias)<=3.8))
  assert(similar.some(m=>m.bias!==0))
  const empty=structuredClone(b)
  empty.state[0].energy=0
  assert(sameAction(rank(s,empty,[sample])[0].a,PASS))
})

test('imported profiles play a full game, and serialized replay is independent of later coaching',()=>{
  const db=makeCatalog([],[])
  const pool=compilePool(db,[{name:'demo',rows:sampleRows()}])
  assert.deepEqual(pool.problems,[])
  const w=install(db,pool.groups[0])
  assert.throws(()=>toForce(db,emptyDeck(w)))
  const [d1,d2]=analyze(db,w)
  const s:Setup={...fixture(),sides:[toForce(db,d1.deck!),toForce(db,d2.deck!)]}
  const [a,b]=rank(s,begin(s))
  const sample=lesson(s,begin(s),a.a,b.a)
  const game=simulate(s,'demo',[sample],10)
  assert(sameAction(game.steps[0],b.a))
  assert.equal(game.steps[0].trained,true)
  assert.deepEqual(game,simulate(s,'demo',[sample],10))
  const saved=JSON.parse(JSON.stringify(game))
  const replay=reconstruct(saved.setup,saved.steps)
  assert.equal(replay.length,game.steps.length+1)
  assert.equal(replay.filter(f=>!!f.result).length,ROUNDS)
  assert(replay.at(-1)!.board.over)
  assert.deepEqual(scores(replay.at(-1)!.board),game.score)
  for(let i=0;i<game.steps.length;i++){
    assert(legal(s,replay[i].board,game.steps[i]))
    assert.deepEqual(reconstruct(s,game.steps.slice(0,i+1)).at(-1),replay[i+1])
  }
  assert.throws(()=>reconstruct(s,[...game.steps,{...PASS,by:'ai'}]))
})

test('when the opponent has finished the final round the last move maximizes actual score difference',()=>{
  for(let seed=0;seed<40;seed++){
    const s=fixture(seed)
    const b=begin(s)
    b.round=ROUNDS
    b.state[0].spent=1
    b.state[1].spent=2
    b.state[0].power=[seed%5,0,1]
    b.state[1].power=[3,seed%6,2]
    const results=choices(s,b).map(a=>{
      const [p,q]=scores(apply(s,b,a).board)
      return {a,delta:p-q}
    })
    const best=rank(s,b)[0]
    assert.equal(results.find(x=>sameAction(x.a,best.a))!.delta,Math.max(...results.map(r=>r.delta)))
  }
})
