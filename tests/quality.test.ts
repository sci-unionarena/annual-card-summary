import {test} from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {choose,fill,probability,PROFILES,selectColor,type Profile} from '../src/analysis.ts'
import {change,emptyDeck,initialDeck,limitOf,makeCatalog,validate,type Deck} from '../src/cards.ts'
import {gradeDeck,raidInfo,type QualityReport} from '../src/quality.ts'
import {compilePool,install} from '../src/pools.ts'
import {sampleRows} from '../src/sample.ts'

const load=(name:string)=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url),'utf8'))
const db=makeCatalog(load('cards'),load('works'))
const w=db.titles.get('ARK')!
const sample=install(db,compilePool(db,[{name:'测试',rows:sampleRows()}]).groups[0])

function check(before:Deck,after:Deck,quality:QualityReport){
  const {before:b,after:a,swaps,reasons}=quality
  assert.equal(+swaps.reduce((score,s)=>score+s.gain,b.score).toFixed(2),a.score)
  assert.ok(a.score>=b.score&&a.score<=100&&b.score>=0)
  assert.ok(a.opening>=b.opening&&a.redraw>=b.redraw&&a.chain+1e-12>=b.chain)
  assert.ok(a.starters>=b.starters&&a.early>=b.early&&a.supply>=b.supply&&a.offColor<=b.offColor)
  assert.ok(a.core>=b.core&&a.links>=b.links)
  const copy={...before.cards}
  for(const s of swaps){
    assert.ok(s.gain>0&&s.reason.length>0&&copy[s.out]>0)
    if(!--copy[s.out])delete copy[s.out]
    copy[s.in]=(copy[s.in]??0)+1
    assert.deepEqual(validate(db,{...before,cards:copy},true),[])
  }
  assert.deepEqual(copy,after.cards)
  assert.equal(Object.keys(reasons).length,Object.keys(copy).length)
  for(const [key,qty] of Object.entries(copy)){
    const reason=reasons[key]
    assert.equal(reason.qty,qty)
    assert.ok(reason.limit>=reason.qty&&reason.qty>=reason.locked)
    assert.ok(reason.roles.length&&reason.reasons.length)
    assert.ok(reason.partners.every(id=>id!==key&&!!copy[id]))
  }
}

test('同一初稿做受限交换，逐步回放每次换牌且不改变预置与原始输入',()=>{
  const ap=w.apCards[0]
  const deck=change(initialDeck(db),ap,3)
  const original=structuredClone(deck)
  const result=fill(db,deck,'蓝')!
  const initial=fill(db,deck,'蓝','均衡',{optimize:false})!
  assert.deepEqual(result.quality.before,initial.quality.after)
  check(initial.deck,result.deck,result.quality)
  assert.deepEqual(result,fill(db,deck,'蓝'))
  assert.deepEqual(original,deck)
  assert.ok(result.quality.swaps.length<=3)
  assert.deepEqual(result.quality.after,gradeDeck(db,result.deck,'蓝'))
  assert.equal(Object.values(result.changes).reduce((a,b)=>a+b,0),result.added)
  for(const [key,qty] of Object.entries(result.deck.cards)){
    assert.equal(result.quality.reasons[key].locked,deck.cards[key]||0)
    assert.equal((deck.cards[key]||0)+(result.changes[key]||0),qty)
  }
  assert.deepEqual(result.deck.art,deck.art)
  assert.equal(result.deck.cards[ap.id],3)
  assert.throws(()=>gradeDeck(db,deck,'蓝'),/还差/)
})
test('含名称限制的突袭只奖励实际允许的低费搭档，排除低费同名误判',()=>{
  const c=db.byId.get('ARK-1-007')!
  assert.deepEqual([...raidInfo(c).bases].sort(),['米莎','亚历克斯'].sort())
  assert.equal(raidInfo(c).bases.includes(raidInfo(c).key),false)
  const us=compilePool(db,[{name:'突袭',rows:[
    ['卡名','费用','效果','同号上限'],
    ['蓝鸟',3,'突袭〈晴天〉或〈薄雾〉',4],
    ['蓝鸟',1,'',4],['晴天',0,'',4],['薄雾',4,'',4],['支援',0,'',50]
  ]}]).groups[0]
  const own=install(db,us)
  const [raid,same,match,high]=own.cards
  const locked={...emptyDeck(own),cards:{[raid.id]:3,[same.id]:2,[match.id]:1,[high.id]:1}}
  const r=fill(db,locked,'蓝')!
  assert.deepEqual(r.quality.reasons[raid.id].partners,[match.id])
  assert.equal(r.quality.after.links,1)
})
test('同色零费与低费展开区分 AP、事件牌、异色，联合概率按不放回组合枚举复核',()=>{
  const rows=[
    ['卡名','费用','类型','颜色','消耗AP','产能','同号上限'],
    ['通用',0,'角色','全',1,1,15],['低费',2,'角色','蓝',1,2,20],
    ['异色',0,'角色','红',1,1,10],['双行动',0,'角色','蓝',2,1,10],
    ['无产能',0,'角色','蓝',1,0,10],['事件',0,'事件','蓝',1,1,10],
  ]
  const own=install(db,compilePool(db,[{name:'混合',rows}]).groups[0])
  const d={...emptyDeck(own),cards:Object.fromEntries(own.cards.map((c,i)=>[c.id,[9,15,7,7,6,6][i]]))}
  const q=gradeDeck(db,d,'蓝')
  assert.equal(q.starters,9)
  assert.equal(q.early,24)
  assert.equal(q.supply,39)
  assert.equal(q.offColor,7)
  assert.equal(q.opening,probability(50,9))
  let successes=0
  for(let z=1;z<=7;z++)for(let e=0;e<=7-z;e++){
    if(z+e>=2)successes+=choose(9,z)*choose(15,e)*choose(26,7-z-e)
  }
  assert.ok(Math.abs(successes/choose(50,7)-q.chain)<1e-12)
})
test('体系牌与搭档受保护，同一张牌多次被引用不会重复计分',()=>{
  const members=new Set(sample.cards.filter(c=>c.traits.includes('潮汐队')))
  const [to,from]=[...members]
  const pairs=[{from,to,keyword:'点名配合 · 潮汐测绘师'}]
  const opts={members,pairs,focus:new Map([...members].map(c=>[c.id,4]))}
  const locked={...emptyDeck(sample),cards:{[to.id]:2,[from.id]:1}}
  const first=fill(db,locked,'蓝','均衡',{...opts,optimize:false})!
  const r=fill(db,locked,'蓝','均衡',opts)!
  const repeated=fill(db,locked,'蓝','均衡',{...opts,pairs:Array(12).fill(pairs[0])})!
  check(first.deck,r.deck,r.quality)
  assert.equal(r.quality.after.core,50)
  assert.equal(r.quality.after.links,1)
  assert.deepEqual(r.quality,repeated.quality)
  assert.deepEqual(r.quality.reasons[from.id].partners,[to.id])
  assert.ok(r.quality.swaps.length<=5)
  for(const [key,n] of Object.entries(r.deck.cards)){
    assert.ok(n<=limitOf(db.byId.get(key)!,'asia'))
    if(members.has(db.byId.get(key)!))assert.ok(r.quality.reasons[key].roles.includes('体系'))
  }
})
test('同卡号可用库存优先于结构评分，库存和触发上限不可被交换突破',()=>{
  const [header,...sampleData]=sampleRows()
  const restricted=sampleData.slice(0,18).map((row,i)=>{
    const out=row.slice()
    out[0]='配额';out[12]=i===0?0:i===1?1:i===2?2:4
    if(i>=12&&i<=14)out[11]='COLOR'
    return out
  })
  const own=install(db,compilePool(db,[{name:'库存',rows:[header,...restricted]}]).groups[0])
  const [zero,single]=own.cards
  const result=fill(db,change(emptyDeck(own),single,1),'蓝')!
  assert.equal(result.deck.cards[zero.id],undefined)
  assert.equal(result.deck.cards[single.id],1)
  assert.equal(result.quality.reasons[single.id].limit,1)
  assert.ok(result.stats.triggers.COLOR<=4)
  assert.deepEqual(validate(db,result.deck,true),[])
})

test('官网卡池全作品对照，固定三条曲线，各套均满足构筑约束且结构分不倒退',()=>{
  let games=0,better=0,delta=0,opening=0,combo=0,curve=0
  const totals={before:{score:0,opening:0,chain:0,supply:0,curveError:0},after:{score:0,opening:0,chain:0,supply:0,curveError:0}}
  for(const work of db.works){
    if(!work.available||work.custom)continue
    const blank=emptyDeck(work),color=selectColor(db,blank)
    for(const p of Object.keys(PROFILES) as Profile[]){
      const r=fill(db,blank,color,p)!
      assert.deepEqual(validate(db,r.deck,true),[])
      const {before,after}=r.quality
      const initial={...r.deck,cards:{...r.deck.cards}}
      for(const swap of [...r.quality.swaps].reverse()){
        if(!--initial.cards[swap.in])delete initial.cards[swap.in]
        initial.cards[swap.out]=(initial.cards[swap.out]??0)+1
      }
      assert.deepEqual(before,gradeDeck(db,initial,color,p))
      assert.deepEqual(after,gradeDeck(db,r.deck,color,p))
      for(const k of Object.keys(totals.before) as (keyof typeof totals.before)[]){
        totals.before[k]+=before[k]
        totals.after[k]+=after[k]
      }
      assert.ok(after.score>=before.score&&after.score<=100&&before.score>=0)
      assert.ok(after.opening>=before.opening&&after.chain+1e-12>=before.chain)
      assert.ok(after.supply>=before.supply&&after.links>=before.links)
      if(after.score>before.score)better++
      games++
      delta+=after.score-before.score
      opening+=after.opening-before.opening
      combo+=after.chain-before.chain
      curve+=before.curveError-after.curveError
    }
  }
  assert.ok(games>=177&&better>games/2)
  assert.ok(opening>0&&combo>0&&curve>0)
  const mean=(v:typeof totals.before)=>Object.fromEntries(Object.entries(v).map(([key,x])=>[key,+(x/games).toFixed(6)]))
  console.log(JSON.stringify({decks:games,improved:better,before:mean(totals.before),after:mean(totals.after),
    meanScoreGain:delta/games,meanOpeningGain:opening/games,meanChainGain:combo/games,meanCurveErrorDrop:curve/games}))
})
