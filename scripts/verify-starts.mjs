/**
 * Reproducible independent resource test. Run from any directory:
 * node scripts/verify-starts.mjs [output.json] [samples-per-pair]
 * This test uses the proposed card counts and swap log, never its quality score.
 */
import assert from 'node:assert/strict'
import {mkdirSync,writeFileSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import rows from '../public/data/cards.json' with {type:'json'}
import titles from '../public/data/works.json' with {type:'json'}
import {makeCatalog,validate} from '../src/cards.ts'
import {plansFor} from '../src/engines.ts'

const out=process.argv[2]?resolve(process.argv[2]):fileURLToPath(new URL('../verification/analysis/stress.json',import.meta.url))
const trials=Number(process.argv[3]??20000)
assert(Number.isInteger(trials)&&trials>=100&&trials<=1000000,'Use 100–1,000,000 paired samples per plan')
const db=makeCatalog(rows,titles)
const seed=20261226,size=50,seen=9,slots=4
const thresholds=[3,4]
const rounded=x=>Number(x.toFixed(9))
const entries=fn=>Object.fromEntries(thresholds.map(k=>[k,fn(k)]))

// Independent binomial table, using Pascal's recurrence. Its largest used
// coefficient C(50,9) is below Number.MAX_SAFE_INTEGER.
const ways=Array.from({length:size+1},()=>Array(seen+1).fill(0))
for(let n=0;n<=size;n++){
  ways[n][0]=1
  for(let k=1;k<=Math.min(n,seen);k++)ways[n][k]=ways[n-1][k-1]+ways[n-1][k]
}
const total=ways[size][seen]
assert.equal(total,2505433700)

// 0 is a non-producer. Codes 1..16 store the requirement (0..3) and
// output (1..4). Costs >=4 cannot help before reaching either threshold.
function code(id,color){
  const c=db.byId.get(id)
  assert(c&&c.kind!=='AP')
  if((c.color!==color&&c.color!=='全')||c.kind==='事件'||c.ap!==1||c.cost>=4||!c.gen)return 0
  return 4*c.cost+Math.min(4,c.gen)
}
const cost=i=>(i-1)>>2
const gain=i=>((i-1)&3)+1

// Exact reference. Enumerate all class-count vectors of a nine-card sample,
// weighted by the count of physical choices. For any feasible ordering a
// cheaper producer can move ahead of a dearer one without making it infeasible.
// Processing in increasing cost therefore suffices. dp[s] is the maximum
// energy reached with exactly s slots. Descending s prevents card reuse.
function exact(pile){
  const counts=Array(17).fill(0)
  for(const c of pile)counts[c]++
  const kinds=counts.flatMap((n,i)=>n&&i?[i]:[])
  const dp=new Int16Array(slots+1)
  const picked=new Uint8Array(kinds.length)
  let mass=0,reach3=0,reach4=0
  function walk(i,left,weight){
    if(i<kinds.length){
      const amount=counts[kinds[i]]
      for(let count=0;count<=Math.min(amount,left);count++){
        picked[i]=count
        walk(i+1,left-count,weight*ways[amount][count])
      }
      return
    }
    if(left>counts[0])return
    const multiplicity=weight*ways[counts[0]][left]
    mass+=multiplicity
    dp[0]=0
    dp.fill(-1,1)
    let peak=0
    for(let j=0;j<kinds.length&&peak<4;j++){
      const k=kinds[j],need=cost(k),power=gain(k)
      for(let n=0;n<picked[j];n++)for(let used=slots;used;used--){
        if(dp[used-1]<need)continue
        const next=dp[used-1]+power
        if(next>dp[used])dp[used]=next
        if(next>peak)peak=next
      }
    }
    if(peak>=3)reach3+=multiplicity
    if(peak>=4)reach4+=multiplicity
  }
  walk(0,seen,1)
  assert.equal(mass,total)
  assert(reach3>=reach4&&reach3<=total)
  return {3:reach3,4:reach4}
}

// A separate simulation works on individual physical copies. Taking the
// largest affordable output first is safe: if an optimal line uses it later,
// swap those two steps; if it never uses it, replace the first step.
function simulateHand(hand){
  let energy=0
  for(let action=0;action<slots;action++){
    let best=0,slot=-1
    for(let i=0;i<seen;i++){
      const key=hand[i]
      if(!key||cost(key)>energy)continue
      const strength=gain(key)
      if(strength>best){best=strength;slot=i}
    }
    if(slot<0)break
    energy+=best
    hand[slot]=0
    if(energy>=4)break
  }
  return energy
}
function randomFor(key){
  let s=seed
  for(let j=0;j<key.length;j++)s=Math.imul(s^key.charCodeAt(j),16777619)
  return ()=>{
    s=(s+0x6d2b79f5)|0
    let a=Math.imul(s^s>>>15,1|s)
    a^=a+Math.imul(a^a>>>7,61|a)
    return (a^a>>>14)>>>0
  }
}
const bound=Array.from({length:seen},(_,i)=>Math.floor(4294967296/(size-i))*(size-i))
function sample(before,after,key){
  const order=Uint8Array.from({length:size},(_,i)=>i),a=new Uint8Array(seen),b=new Uint8Array(seen)
  const random=randomFor(key)
  const counts=entries(()=>({before:0,after:0,gained:0,lost:0}))
  for(let t=0;t<trials;t++){
    let same=true
    for(let i=0;i<seen;i++){
      let u
      do u=random();while(u>=bound[i])
      const j=i+u%(size-i)
      const pos=order[j]
      order[j]=order[i];order[i]=pos
      a[i]=before[pos];b[i]=after[pos]
      if(a[i]!==b[i])same=false
    }
    const xa=simulateHand(a),xb=same?xa:simulateHand(b)
    for(let k=3;k<=4;k++){
      const r=counts[k]
      if(xa>=k)r.before++
      if(xb>=k)r.after++
      if(xa<k&&xb>=k)r.gained++
      if(xa>=k&&xb<k)r.lost++
    }
  }
  for(const k of thresholds){
    const r=counts[k]
    assert.equal(r.after-r.before,r.gained-r.lost)
  }
  return counts
}

// Sanity cases ensure that a large number of costly producers cannot self-start.
for(const [hand,expected] of [
  [[5,5,5,5],0],[[1,1,1,1],4],[[1,6,13],4],[[1,9,9],1],[[1,1,9],3],
]){
  const state=new Uint8Array(seen)
  state.set(hand)
  assert.equal(simulateHand(state),expected)
}
assert.deepEqual(exact(Array(50).fill(1)),{3:total,4:total})
assert.deepEqual(exact(Array(50).fill(6)),{3:0,4:0})

function pools(plan){
  const post=plan.deck,pre={...post,cards:{...post.cards}}
  assert.deepEqual(validate(db,post,true),[])
  for(const move of [...plan.quality.swaps].reverse()){
    assert(pre.cards[move.in]>0,'Swap history cannot reconstruct the initial draft')
    if(--pre.cards[move.in]===0)delete pre.cards[move.in]
    pre.cards[move.out]=(pre.cards[move.out]??0)+1
    assert.deepEqual(validate(db,pre,true),[])
  }
  const left=[],right=[],common=[],changes=[]
  const keys=[...new Set([...Object.keys(pre.cards),...Object.keys(post.cards)])].sort()
  for(const id of keys){
    if(db.byId.get(id).kind==='AP')continue
    const x=pre.cards[id]??0,y=post.cards[id]??0,shared=Math.min(x,y),v=code(id,plan.palette)
    for(let i=0;i<shared;i++)common.push(v)
    for(let i=shared;i<x;i++)left.push(v)
    for(let i=shared;i<y;i++)right.push(v)
    if(x!==y)changes.push({id,delta:y-x})
  }
  assert.equal(common.length+left.length,size)
  assert.equal(common.length+right.length,size)
  return {before:common.concat(left),after:common.concat(right),changes}
}
const plans=[],skipped=[]
let maxDifference=0,represented=0
for(const work of db.works){
  const recommendations=plansFor(db,work).filter(p=>p.deck)
  if(!recommendations.length){skipped.push(work.id);continue}
  represented++
  for(const p of recommendations){
    const {before,after,changes}=pools(p)
    const x=exact(before),y=exact(after)
    const checks=sample(before,after,p.key)
    for(const k of thresholds){
      const error=Math.max(Math.abs(checks[k].before/trials-x[k]/total),Math.abs(checks[k].after/trials-y[k]/total))
      maxDifference=Math.max(maxDifference,error)
      // A generous tolerance catches gross model/sampler disagreement. Exact
      // integer masses, not Monte Carlo signs, determine all regressions.
      assert(error<4/Math.sqrt(trials),p.key+' · '+k+' 点抽样与精确结果差异过大')
    }
    plans.push({key:p.key,work:work.id,name:work.name,theme:p.label,color:p.palette,profile:p.profile,mixed:p.mixed,
      changes,energy:entries(k=>({beforeCount:x[k],afterCount:y[k],before:rounded(x[k]/total),after:rounded(y[k]/total),
        change:rounded((y[k]-x[k])/total),sample:checks[k]}))})
  }
}
assert(plans.length>0)
function group(list){
  return {plans:list.length,changedDecks:list.filter(p=>p.changes.length).length,energy:entries(k=>{
    let improved=0,declined=0,x=0,y=0,xs=0,ys=0,gained=0,lost=0
    for(const p of list){
      const v=p.energy[k]
      improved+=+(v.afterCount>v.beforeCount)
      declined+=+(v.afterCount<v.beforeCount)
      x+=v.beforeCount;y+=v.afterCount
      xs+=v.sample.before;ys+=v.sample.after
      gained+=v.sample.gained;lost+=v.sample.lost
    }
    const n=list.length*total,m=list.length*trials
    return {improved,unchanged:list.length-improved-declined,declined,before:rounded(x/n),after:rounded(y/n),
      change:rounded((y-x)/n),sample:{before:rounded(xs/m),after:rounded(ys/m),gained,lost}}
  })}
}
const grouped=field=>Object.fromEntries([...new Set(plans.map(p=>p[field]))].sort().map(value=>[value,group(plans.filter(p=>p[field]===value))]))
const regressions=entries(k=>plans.filter(p=>p.energy[k].afterCount<p.energy[k].beforeCount)
  .sort((a,b)=>a.energy[k].change-b.energy[k].change)
  .map(p=>({key:p.key,work:p.work,name:p.name,theme:p.theme,color:p.color,profile:p.profile,changes:p.changes,
    before:p.energy[k].before,after:p.energy[k].after,change:p.energy[k].change})))
const summary={works:represented,skipped,pairedHands:trials*plans.length,maxAbsoluteSamplingError:rounded(maxDifference),...group(plans)}
const result={
  method:{
    version:1,seed,samplesPerPlan:trials,physicalHandsPerDeck:total,deckSize:size,seen,slots,
    scope:'所有可生成的默认体系方案等权。按换牌日志逆推初稿，逐步复核合法性，未使用结构评分。只测静态供能路径，不能解释为实战胜率。',
    assumptions:'不放回看 9 张，任意排序，不换手、不抽补、不用额外效果。从 0 能量起，至多放 4 张主色或通用、消耗 1 AP、产能为正的非事件牌。费用是门槛，不扣能量。每次立即增加印刷产能。忽略回合、登场限制、对手和退场。',
    exact:'按费用和产能分组枚举物理组合，用限位动态规划求最大产能。增减依据精确组合数。before、after 和 change 为小数概率，change 等于调整后减初稿。',
    paired:'按卡号排序，对齐所有未更换的物理副本，剩余副本各自按卡号排列。每个方案从固定种子和方案键初始化，部分 Fisher–Yates 同步抽取同一组 9 个位置，以可登场的最高产能优先进行独立模拟。gained 和 lost 为达到阈值的配对样本净变化前的双向计数。',
  },
  summary,byWork:grouped('work'),byColor:grouped('color'),regressions,plans
}
mkdirSync(dirname(out),{recursive:true})
writeFileSync(out,JSON.stringify(result,null,2)+'\n')
console.log(JSON.stringify({summary,largestDrops:entries(k=>regressions[k].slice(0,2))},null,2))
