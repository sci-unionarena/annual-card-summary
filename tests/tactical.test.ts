import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {
  actionKey,apply,begin,choices,legal,other,PASS,ROUNDS,sameAction,scores,seats,toForce,
  type Action,type Board,type Force,type Setup,type Side,type Skill,type Token,
} from '../src/battle.ts'
import {rank,lesson} from '../src/coach.ts'
import {tacticalRank} from '../src/tactical.ts'
import {makeCatalog} from '../src/cards.ts'
import {analyze} from '../src/engines.ts'
import {compilePool,install} from '../src/pools.ts'
import {sampleRows} from '../src/sample.ts'

function force(cards:[Skill,number][]):Force{
  const tokens:Token[]=Array.from({length:13},(_,i)=>{
    const [skill,power]=cards[i%cards.length]
    return {key:'unit'+i,name:skill+i,color:'全',skill,power,cost:2,tags:[i%2],count:i<12?4:2}
  })
  return {label:'demo',series:'test',origin:'fixture',recipe:{},tokens,custom:true}
}
function fixture(first:Side=0):Setup{
  const troops=force([['补给',4],['侦察',3],['充能',3],['支援',3],['连携',5],['压制',5],['驻留',4]])
  return {v:1,seed:209,first,trained:true,styles:['均衡','均衡'],sides:[troops,structuredClone(troops)],mode:'play'}
}

test('the tactical policy never reads the shuffle seed, enemy hand or either real draw pile',()=>{
  for(const first of seats){
    const s=fixture(first),b=begin(s)
    b.state[first].hand=[0,1,2,3,4]
    const before=structuredClone(b)
    const options=tacticalRank(s,b)
    assert.deepEqual(b,before)
    assert.deepEqual(options.map(r=>actionKey(r.a)).sort(),choices(s,b).map(actionKey).sort())
    const correction=lesson(s,b,options[0].a,options[1].a)
    const trained=tacticalRank(s,b,[correction])
    const deny=()=>{throw Error('private information')}
    Object.defineProperty(s,'seed',{get:deny})
    Object.defineProperty(b.state[other(first)],'hand',{get:deny})
    for(const p of b.state)Object.defineProperty(p,'deck',{get:deny})
    assert.deepEqual(tacticalRank(s,b),options)
    assert.deepEqual(tacticalRank(s,b,[correction]),trained)
    assert(options[0].reason.includes('抽样'))
    assert(sameAction(trained[0].a,options[1].a))
  }
})

test('exact corrections including passing take priority, optional training and explanations agree',()=>{
  const s=fixture(),b=begin(s)
  const options=tacticalRank(s,b)
  const teach=lesson(s,b,options[0].a,PASS)
  const [preferred]=tacticalRank(s,b,[teach])
  assert(preferred.exact&&sameAction(preferred.a,PASS))
  assert.match(preferred.reason,/纠正/)
  assert.deepEqual(tacticalRank({...s,trained:false},b,[teach]),options)
  assert.deepEqual(tacticalRank(s,b,[],false),options.map(r=>({...r,reason:''})))
  b.state[0].energy=0
  assert.deepEqual(tacticalRank(s,b).map(r=>r.a),[PASS])
  assert.deepEqual(tacticalRank(s,{...b,over:true}),[])
})

test('a known four-power counter on the final move reverses the tempting immediate lead',()=>{
  const s=fixture(1)
  s.sides=[force([['部署',5],['支援',3],['守备',3]]),force([['部署',4]])]
  let b=begin(s)
  b.round=ROUNDS;b.turn=0;b.focus=0
  const [p,q]=b.state
  p.power=[0,3,0];p.recent=[2];p.hand=[0,1,1,0,0]
  q.hand=[0,1,2,3,4]
  p.energy=q.energy=9
  b=apply(s,b,{token:0,lane:2}).board
  b=apply(s,b,{token:0,lane:1}).board
  // A support on the left looks better immediately but loses the double
  // lane to a four-power reply. Five power secures it against all replies.
  function worst(move:Action){
    const after=apply(s,b,move).board
    return Math.min(...choices(s,after).map(a=>{
      const [one,two]=scores(apply(s,after,a).board)
      return one-two
    }))
  }
  const next=tacticalRank(s,b)[0].a
  assert.equal(worst(rank(s,b)[0].a),-1)
  assert.deepEqual(next,{token:0,lane:0})
  assert.equal(worst(next),2)
  // Only the remaining public recipe changes. The played token is unchanged.
  for(const [i,c] of s.sides[1].tokens.entries())if(i)c.power=6
  assert.deepEqual(tacticalRank(s,b)[0].a,{token:1,lane:1})
})

test('a complete game stays legal and the final unopposed choice maximizes actual score margin',()=>{
  const s=fixture(1)
  let b=begin(s)
  for(let turn=0;!b.over;turn++){
    assert(turn<ROUNDS*4)
    const options=tacticalRank(s,b)
    assert(options.every(r=>legal(s,b,r.a)&&Number.isFinite(r.score)))
    assert(options[0].reason)
    for(const r of options){
      if(!r.next)continue
      const step=apply(s,b,r.a).board
      assert.equal(step.round,b.round)
      const ownAgain:Board={...step,turn:b.turn}
      assert(legal(s,ownAgain,r.next),'anticipated follow-up must already be in hand')
    }
    if(b.round===ROUNDS&&b.state[other(b.turn)].spent===2&&b.state[b.turn].spent===1){
      const margins=options.map(r=>{
        const tally=scores(apply(s,b,r.a).board)
        return tally[b.turn]-tally[other(b.turn)]
      })
      assert.equal(margins[0],Math.max(...margins))
    }
    b=apply(s,b,options[0].a).board
  }
  assert.deepEqual(tacticalRank(s,b),[])
})

// Optional performance study. Both policies get both seats AND both starting
// orders on identical boards. No timing or win-rate assertion in ordinary CI.
// TACTICAL_BENCH=1 node --experimental-strip-types --test tests/tactical.test.ts
if(process.env.TACTICAL_BENCH==='1')test('paired baseline study',()=>{
  function read(file:string){
    return JSON.parse(readFileSync(new URL('../public/data/'+file+'.json',import.meta.url),'utf8'))
  }
  const db=makeCatalog(read('cards'),read('works'))
  const demo=install(db,compilePool(db,[{rows:sampleRows(),name:'template'}]).groups[0])
  const timings:number[]=[],outcomes=[[0,0,0],[0,0,0]]
  let games=0,margin=0
  for(const id of ['demo','ARK','AOT','HTR','EVA','GIM','CSM','BLK']){
    const work=id==='demo'?demo:db.works.find(w=>w.id===id)!
    const decks=analyze(db,work).map(plan=>toForce(db,plan.deck!))
    for(let i=0;i<6;i++)for(const first of seats)for(const seat of seats){
      const s:Setup={v:1,first,seed:131071+6937*i,mode:'auto',trained:false,styles:['均衡','均衡'],
        sides:[decks[i%decks.length],decks[(i+1+Math.floor(i/decks.length))%decks.length]]}
      let b=begin(s)
      while(!b.over){
        const started=performance.now()
        const a=(b.turn===seat?tacticalRank:rank)(s,b,[],false)[0].a
        if(b.turn===seat)timings.push(performance.now()-started)
        b=apply(s,b,a).board
      }
      const result=scores(b)
      const delta=result[seat]-result[other(seat)]
      outcomes[first===seat?0:1][1-Math.sign(delta)]++
      margin+=delta
      games++
    }
  }
  assert.equal(games,192)
  timings.sort((a,b)=>a-b)
  console.log({games,firstWDL:outcomes[0],secondWDL:outcomes[1],meanMargin:margin/games,decisions:timings.length,
    meanMs:timings.reduce((a,b)=>a+b,0)/timings.length,p95Ms:timings[Math.floor(.95*timings.length)],maxMs:timings.at(-1)})
})

