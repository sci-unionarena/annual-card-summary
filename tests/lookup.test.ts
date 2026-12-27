import {test} from 'node:test'
import assert from 'node:assert/strict'
import {change,emptyDeck,makeCatalog,validate,type Card} from '../src/cards.ts'
import {coverLookups,deckLookups,evaluateLookup,lookupOdds,lookupPrompt,lookupSwap,parseLookup} from '../src/lookup.ts'

function sample(){
  const rows=Array.from({length:15},(_,i)=>{
    const id='LAB-1-'+String(i).padStart(3,'0')
    return [id,i===0?'红或蓝':'甲'+i,'原'+i,i===14?'AP':'角色','红',1,1,i===2?4500:2000,1,'',i<2?['航线']:[],[],[['P/'+id,'U',0]],'']
  })
  const db=makeCatalog(rows,[['LAB','测试','Lab','']])
  const [a,b,c]=db.all
  const d=db.all.reduce((d,c,i)=>i===13?d:change(d,c,i===14?3:i===12?2:4),emptyDeck(db.works[0],'测试','asia'))
  assert.deepEqual(validate(db,d,true),[])
  return {db,d,a,b,c}
}
function must(c:Card){
  const rule=parseLookup(c)?.rule
  assert(rule)
  return rule
}

test('导入中文正文按完整词组提取，同名和特征取并集，不把发动的一张或 AP 当余牌',()=>{
  const {a,db,d}=sample()
  a.effect='查看自己牌库顶3张牌，选择其中最多2张〈红或蓝〉或【特征：航线】加入手牌。'
  const rule=must(a)
  const r=evaluateLookup(db,d,rule)!
  assert.equal(r.hits,7)
  assert.equal(r.n,49)
  assert.equal(r.targets.length,2)
  assert.equal(r.full.favorable,7n*6n/2n*42n+35n)
  assert.match(lookupPrompt(db,d).join(''),/剩余 49 张中 7 张匹配/)
  assert.equal(evaluateLookup(db,change(d,a,-4),rule),null)
})

test('只匹配检索句，把后续点名奖励与触发分离',()=>{
  const {a,b,c,db,d}=sample()
  a.effect='自分の山札の上から5枚見る。その中からキャラカードを1枚まで公開し手札に加える。公開したカードが〈甲1〉の場合、カードを1枚引く。'
  b.extraTrigger=a.effect
  assert.equal(parseLookup(b),null)
  assert.equal(evaluateLookup(db,d,must(a))!.hits,49)
  assert(!must(a).matches({...c,series:'ALT'}))
  a.effect='查看4張自己卡組上面的卡片。公開其中最多1張〈甲1〉或BP為4500的角色卡並加入手牌。'
  assert.equal(evaluateLookup(db,d,must(a))!.hits,8)
  a.effect='自分の山札の上から7枚見る。その中から〈甲2〉以外のBPが4500の赤のキャラカードを1枚まで公開し手札に加える。'
  assert.equal(evaluateLookup(db,d,must(a))!.hits,0)
})

test('多段、异名限制和不足的余牌不生成虚假概率',()=>{
  const {a}=sample()
  a.effect='查看5張自己卡組上面的卡片。公開其中最多2張，卡片名稱各不相同的角色卡並加入手牌。'
  assert(parseLookup(a)?.reason)
  a.effect+=a.effect
  assert.match(parseLookup(a)!.reason!,/多段/)
  for(const bad of [[2,1,3,1],[50,51,4,2],[49,5,2,3],[49,5,2,0],[49,-1,2,1]]){
    assert.equal(lookupOdds(...bad as [number,number,number,number]),null)
  }
  assert.equal(lookupOdds(49,0,7,1)?.one.fraction,'0 / 1')
  assert.equal(lookupOdds(49,49,7,2)?.full.fraction,'1 / 1')
})

test('两种空检索共用一组目标，保留原卡号及其他检索，不修改原配',()=>{
  const {a,b,c,d,db}=sample()
  a.effect=b.effect='查看3張自己卡組上面的卡片。公開其中最多1張〈甲13〉並加入手牌。'
  c.effect='查看4張自己卡組上面的卡片。公開其中最多1張〈甲3〉並加入手牌。'
  const snap=JSON.stringify(d)
  const single=lookupSwap(db,d,must(a),[],[])!
  assert.equal(single.result.hits,1)
  const alt=coverLookups(db,d,[],[])!
  assert.equal(alt.steps.length,2)
  assert.deepEqual(alt.results.map(x=>x.result.hits),[2,2])
  assert.deepEqual(validate(db,alt.deck,true),[])
  assert.equal(evaluateLookup(db,alt.deck,must(c))?.hits,4)
  assert(Object.keys(d.cards).every(k=>alt.deck.cards[k]>0))
  assert.equal(JSON.stringify(d),snap)
  assert.equal(coverLookups(db,alt.deck,[],[]),null)
  assert.equal(deckLookups(db,alt.deck).length,3)
  db.all[13].stock=0
  assert.equal(coverLookups(db,d,[],[]),null)
  assert.equal(lookupSwap(db,d,must(a),[],[]),null)
})
