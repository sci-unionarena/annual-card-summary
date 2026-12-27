import {test} from 'node:test'
import assert from 'node:assert/strict'
import {apply,begin,place,reconstruct,scores,type Setup,type Force,type Token} from '../src/battle.ts'
import {handEstimate,pickSearch,validFx,type SearchFx,type BattleFx} from '../src/battleFx.ts'
import {compileFx} from '../src/compileFx.ts'
import {decide,simulate,autoDecision} from '../src/coach.ts'
import {compilePool,install} from '../src/pools.ts'
import {makeCatalog} from '../src/cards.ts'
import {verifyTrace} from '../src/decisionReview.ts'
import {analyzeGames,serializable} from '../src/arenaReport.ts'

function scenario(fx:BattleFx[]){
  const tokens:Token[]=Array.from({length:13},(_,i)=>({
    name:'信号'+i,key:'Z'+i,cost:1,power:3,tags:[],count:i===12?2:4,color:'蓝',skill:'部署',
  }))
  Object.assign(tokens[0],{skill:'充能',fx})
  const f:Force={label:'演练',series:'1',origin:'1',tokens,recipe:{},custom:true}
  const s:Setup={sides:[f,structuredClone(f)],v:1,styles:['均衡','均衡'],first:0,mode:'play',seed:7,trained:false}
  const b=begin(s)
  const [p,q]=b.state
  p.hand=[0,1,2,3,4]
  p.deck=[8,9,10,11,12]
  return {s,b,p,q,tokens}
}
const action={token:0,lane:1}
const scan:SearchFx={op:'search',ids:[9,10],n:3,take:1,rest:'bottom',onHit:1}
test('matching is per physical slot with group re-assignment and original-name quotas',()=>{
  const {tokens,p}=scenario([scan])
  const groups:SearchFx={...scan,take:2,groups:[[9,10],[9]]}
  assert.deepEqual(pickSearch(groups,[9,10,8],tokens,p),[1,0])
  assert.deepEqual(pickSearch(groups,[9,8,8],tokens,p),[0])
  assert.deepEqual(pickSearch(groups,[9,9,8],tokens,p),[1,0])
  const distinct={...scan,take:2,unique:tokens.map((_,i)=>i===10?9:i)}
  assert.deepEqual(pickSearch(distinct,[9,10,9],tokens,p),[0])
  assert.deepEqual(pickSearch({...scan,take:2},[9,9,10],tokens,p),[0,1])
  assert(validFx([groups],13))
  for(const x of [{...groups,ids:[9]},{...groups,groups:[[9],[13]]},{...groups,unique:[]},{...scan,n:0},
    {...scan,rest:'hand'},{...scan,ids:[9,9]},{...scan,ids:[0.3]},{...scan,perHit:2},{op:'boost',n:1,code:''}]){
    assert(!validFx([x],13))
  }
})
test('filter before choosing, put leftovers on the bottom, discard only after a hit',()=>{
  const {s,b,p,tokens}=scenario([scan])
  tokens[8].power=11
  tokens[9].power=7
  const original=structuredClone(b)
  const hit=apply(s,b,action)
  const after=hit.board.state[0]
  assert.deepEqual(b,original)
  assert.deepEqual(after.deck,[11,12,8,10])
  assert.deepEqual(after.hand,[2,3,4,9])
  assert.deepEqual(after.discard,[1])
  assert.equal(after.energy,3,'program must replace the legacy charge')
  assert.deepEqual(hit.effects?.map(x=>[x.op,x.amount]),[['search',1],['discard',1]])
  assert(!JSON.stringify(hit.effects).includes('信号'))
  p.deck=[8,11,12,10,9]
  const miss=apply(s,b,action)
  assert.deepEqual(miss.board.state[0].deck,[10,9,8,11,12])
  assert.equal(miss.board.state[0].discard,undefined)
  assert.equal(miss.effects?.length,1)
  assert.equal(miss.effects?.[0].amount,0)
})
test('short and empty decks, conditional draw, removed cards and multiple discards conserve copies',()=>{
  const {s,p,q}=scenario([{...scan,rest:'discard',onMiss:1}])
  for(const pile of [[8,11,12,7],[11],[]]){
    p.deck=pile
    const [x]=place(s,0,p,q,action,true)
    assert.deepEqual(x.out,pile.slice(0,3))
    assert.deepEqual(x.hand,[1,2,3,4,...pile.slice(3)])
    assert.equal(x.deck.length,0)
  }
  const other=scenario([{...scan,take:2,perHit:true}])
  const x=apply(other.s,other.b,action).board.state[0]
  assert.equal(x.discard?.length,2)
  assert.equal(x.hand.length,4)
})
test('combo checks actual plays across the last two rounds, assist needs prior lane power, weaken clamps',()=>{
  const {s,b,p,q}=scenario([{op:'link',ids:[2],n:3},{op:'assist',n:2},{op:'reduce',n:5}])
  p.priorPlays=[2];q.power[1]=3
  const first=apply(s,b,action)
  assert.equal(first.board.state[0].power[1],3)
  assert.equal(first.board.state[1].power[1],0)
  assert.deepEqual(first.effects?.map(x=>x.amount),[0,0,3])
  p.recent=[2];p.power[1]=1
  assert.equal(apply(s,b,action).board.state[0].power[1],9)
  p.played=[2];p.recent=[]
  assert.equal(apply(s,b,action).board.state[0].power[1],9)
  s.sides[0].tokens[0].fx=[{op:'clear',n:2}]
  assert.equal(apply(s,b,action).board.state[1].power[1],3)
  q.power[1]=2
  assert.equal(apply(s,b,action).board.state[1].power[1],0)
})
test('Chinese table compiles ordered draw-discard and lookup, rejecting special timing or payment',()=>{
  const db=makeCatalog([],[])
  const rows=[['卡号','卡名','类型','颜色','费用','特征','效果'],...[
    '【登场时】抽2张牌，然后弃1张手牌。',
    '查看自己牌库顶3张牌，选择其中最多1张【特征：导航】加入手牌。其余放回牌库底。若命中，弃1张手牌。',
    '【退场时】查看自己牌库顶3张牌，选择其中最多1张【特征：导航】加入手牌。',
    '若弃1张手牌，查看自己牌库顶3张牌，选择其中最多1张【特征：导航】加入手牌。'
  ].map((effect,i)=>['LAB-'+i,'测试'+i,'角色','蓝','1',i?'船':'导航',effect])]
  const bundle=compilePool(db,[{name:'航海',rows}]).groups[0]
  const cards=install(db,bundle).cards
  assert.deepEqual(compileFx(cards[0],cards),[{op:'draw',n:2},{op:'discard',n:1}])
  assert.deepEqual(compileFx(cards[1],cards),[{...scan,ids:[0]}])
  for(const i of [2,3])assert.deepEqual(compileFx(cards[i],cards),[{op:'defer'}])
})
test('human mode and self-play share lane calculations, and both policies change the winning move',()=>{
  for(const thinking of [false,true]){
    const {s,b,p,q,tokens}=scenario([{op:'reduce',n:6}])
    Object.assign(b,{focus:1,round:6});p.spent=1;q.spent=2
    p.hand=[1,0];q.power=[0,7,0];tokens[1].power=6
    s.thinking=thinking
    const old=structuredClone(s)
    delete old.sides[0].tokens[0].fx
    assert.notDeepEqual(decide(old,b)[0].a,action)
    assert.deepEqual(decide(s,b)[0].a,action)
    const step=autoDecision(s,b,[])
    assert(verifyTrace(s,b,step))
    assert.match(step.trace!.reason,/削去 6/)
    const real=apply(s,b,action)
    assert.deepEqual(real,apply({...s,mode:'auto'},b,step))
    assert.deepEqual(scores(real.board),[2,0])
  }
})
test('both AIs ignore the shuffle, hidden zones and rival discard identities, even on complex searches',()=>{
  const {s,b,tokens,p}=scenario([{...scan,n:7},{op:'draw',n:2},{op:'discard',n:1}])
  const base=handEstimate(tokens,p,tokens[0])
  assert(base>handEstimate(tokens,{...p,out:[9,9,9,9,10,10,10,10]},tokens[0]))
  const expected=[false,true].map(thinking=>decide({...s,thinking},b))
  const deny={get:()=>{throw Error('hidden zone accessed')}}
  Object.defineProperty(s,'seed',deny)
  for(const key of ['hand','discard','out'])Object.defineProperty(b.state[1],key,deny)
  for(const player of b.state)Object.defineProperty(player,'deck',deny)
  for(const i of [0,1]){
    s.thinking=!!i
    assert.deepEqual(decide(s,b),expected[i])
  }
})
test('all zones conserve copies on every frame, totals and public effect tallies regenerate from backup',()=>{
  const {s}=scenario([scan,{op:'draw',n:2},{op:'discard',n:1}])
  for(const side of s.sides)side.tokens.forEach((t,i)=>{if(i)t.fx=[{op:'search',ids:[3,5,9],n:5,take:2,rest:'discard'}]})
  const game=simulate({...s,mode:'auto'},'test')
  const frames=reconstruct(game.setup,game.steps)
  assert.deepEqual(frames,reconstruct(JSON.parse(JSON.stringify(s)),game.steps))
  for(const f of frames)for(const p of f.board.state){
    const all=[p.hand,p.deck,p.discard,p.out,p.priorPlays,p.recent,p.played].flatMap(a=>a??[])
    for(const [i,c] of s.sides[0].tokens.entries())assert.equal(all.filter(j=>j===i).length,c.count)
  }
  const stats=serializable(analyzeGames([game]).rows[0]).effects
  const searches=frames.flatMap(f=>f.effects??[]).filter(e=>e.op==='search')
  assert(searches.length)
  const group=analyzeGames([game]).rows[0]
  const targets=serializable(group).targets
  assert.equal(targets.reduce((n,t)=>n+t.attempts,0),searches.length)
  assert.equal(targets.reduce((n,t)=>n+t.hits,0),searches.filter(e=>e.amount).length)
  assert(targets.every(t=>t.copies<=12&&!('sample' in t)))
  assert.equal(stats['检索'].resolved,searches.length)
  assert.equal(stats['检索'].changed,searches.filter(e=>e.amount>0).length)
})
