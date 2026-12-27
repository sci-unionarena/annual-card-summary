import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeCatalog,emptyDeck,change,validate,type Card} from '../src/cards.ts'
import {lookupOdds,parseLookup,coverLookups,evaluateLookup,lookupPrompt,type Lookup} from '../src/lookup.ts'
import {quotaFull,coverage,preservesTarget,type Quota} from '../src/lookupQuota.ts'

const quota=(n:number):Quota=>({kind:'each',groups:Array.from({length:n},(_,i)=>({label:String(i),matches:()=>false}))})
// Independent small-deck oracle: enumerate actual positions, then try to
// assign an unused physical card to each successive group.
function possible(cards:number[],slots:number):boolean{
  if(!slots)return true
  return cards.some((mask,i)=>(mask&(1<<(slots-1)))&&possible(cards.filter((_,j)=>j!==i),slots-1))
}
function enumerate(cards:number[],draw:number,hit:(selection:number[])=>boolean){
  let count=0n,good=0n
  function step(start:number,left:number,selection:number[]){
    if(!left){count++;if(hit(selection))good++;return}
    for(let i=start;i<=cards.length-left;i++)step(i+1,left-1,[...selection,cards[i]])
  }
  step(0,draw,[])
  return [good,count]
}
test('重叠组按实体张分配，多个分法不能重复计数，穷举两组及三组',()=>{
  for(const n of [2,3]){
    const types=(1<<n)-1
    for(let pattern=0;pattern<128;pattern++){
      const deck=[0,0,...Array.from({length:7},(_,i)=>pattern&(1<<i)?i%types+1:0)]
      const bins=Array.from(new Set(deck.filter(Boolean)),mask=>({mask,qty:deck.filter(k=>k===mask).length,label:''}))
      for(let draw=n;draw<=6;draw++){
        const p=quotaFull(deck.length,draw,n,quota(n),bins)!
        assert.deepEqual([p.favorable,p.total],enumerate(deck,draw,x=>possible(x,n)))
      }
    }
  }
})
test('异名取满按印刷名合并同名复数，简单抓到两张不等于两种',()=>{
  for(const deck of [[0,0,1,1,1,2,3],[0,1,2,2,2,3,3],[1,1,1,1,1,1,1]]){
    const bins=Array.from(new Set(deck.filter(Boolean)),k=>({mask:0,qty:deck.filter(x=>x===k).length,label:String(k)}))
    for(let draw=2;draw<=7;draw++)for(let take=2;take<=Math.min(draw,3);take++){
      const p=quotaFull(deck.length,draw,take,{kind:'distinct'},bins)!
      assert.deepEqual([p.favorable,p.total],enumerate(deck,draw,x=>new Set(x.filter(Boolean)).size>=take))
    }
  }
  assert.equal(lookupOdds(49,3,5,2,quota(2),[{mask:3,qty:2,label:'AB'}]),null)
  assert.equal(quotaFull(5,4,2,quota(2),[{mask:4,qty:3,label:'错误'}]),null)
})

function fixture(){
  const db=makeCatalog(Array.from({length:15},(_,i)=>{
    const id='LAB-1-'+String(i).padStart(3,'0')
    return [id,i===1||i===13?'星与月':'资料'+i,'原'+i,'角色','蓝',1,1,1500,1,'',i===1||i===14?['水']:[],[],[['X/'+id,'U',0]],'']
  }),[['LAB','虚拟卡表','Lab','']])
  const d=db.all.slice(0,13).reduce((d,c,i)=>change(d,c,i===1?2:4),emptyDeck(db.works[0],'对照','asia'))
  return {db,d,source:db.all[0]}
}
function ruleOf(source:Card):Lookup{
  const r=parseLookup(source)
  assert(r?.rule)
  return r.rule
}
test('导入异名、括号或与两组重叠，已见一张后仍保留分配限制',()=>{
  const {db,d,source}=fixture()
  source.effect='查看自己牌库顶3张牌，选择其中最多各1张〈星与月〉与【特征：水】加入手牌。'
  const rule=ruleOf(source)
  const r=evaluateLookup(db,d,rule)!
  assert.deepEqual(r.bins,[{mask:3,qty:2,label:'A + B'}])
  assert.equal(r.hits,2)
  assert.equal(r.full.favorable,47n)
  assert.equal(coverage(rule,r.bins,1),2)
  assert.equal(lookupOdds(48,1,3,2,rule.quota,[{...r.bins[0],qty:1}])!.full.favorable,0n)
  assert.equal(preservesTarget(rule,db.all[1],db.all[13]),false)
  assert.match(lookupPrompt(db,d)[1],/各取一张/)
  source.effect='自分の山札の上から5枚見る。その中から〔〈星与月〉か〈资料3〉〕と〈资料2〉をそれぞれ1枚まで公開し手札に加える。'
  assert.equal(evaluateLookup(db,d,ruleOf(source))?.hits,10)
  source.effect='查看自己牌库顶5张，选择其中最多2张卡名不同的角色卡加入手牌。'
  assert.equal(ruleOf(source).quota?.kind,'distinct')
})
test('有目标但不能取满时只补缺组，保护原检索，受库存约束',()=>{
  const {db,d,source}=fixture()
  source.effect='查看4張自己卡組上面的卡片，公開其中最多各1張〈资料2〉與〈资料14〉並加入手牌。'
  const rule=ruleOf(source)
  const before=evaluateLookup(db,d,rule)!
  assert.equal(before.hits,4)
  assert.equal(before.full.favorable,0n)
  const variant=coverLookups(db,d,[],[])!
  assert.deepEqual(validate(db,variant.deck,true),[])
  assert.equal(variant.deck.cards[db.all[14].id],2)
  assert.equal(variant.deck.cards[db.all[2].id],4)
  assert.equal(variant.steps.length,2)
  assert(variant.results[0].result.full.favorable>0n)
  db.all[14].stock=0
  assert.equal(coverLookups(db,d,[],[]),null)
})
