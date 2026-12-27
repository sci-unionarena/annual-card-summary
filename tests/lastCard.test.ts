import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {change,emptyDeck,makeCatalog,tally,validate,type Card,type Deck} from '../src/cards.ts'
import {compilePool,install} from '../src/pools.ts'
import {analyze} from '../src/engines.ts'
import {exactPanel,type Groups} from '../src/exact.ts'
import {lastCardOptions} from '../src/lastCard.ts'

const profile={profile:'均衡' as const,palette:'蓝' as const,core:[],members:[],pairs:[]}
const blank:Groups={draw:7,retry:false,minA:1,minB:1,a:[],b:[]}
const fields=['卡号','卡名','类型','颜色','费用','消耗AP','产能','同号上限','持有数量','触发']
function imported(rows:(string|number)[][]){
  const db=makeCatalog([],[])
  const report=compilePool(db,[{name:'星门',rows:[fields,...rows]}])
  assert.deepEqual(report.problems,[])
  const w=install(db,report.groups[0])
  return {db,w}
}

function sample(){
  const {db,w}=imported([
    ['A','星门引路人','角色','蓝',2,1,1,4,4,''],
    ['B','轨道信标','场地','蓝',3,1,1,4,4,'GET'],
    ['C','零费展开','角色','蓝',0,1,1,4,4,''],
    ['D','红色预备','角色','红',1,1,1,4,1,''],
    ['E','事件牌','事件','蓝',0,1,1,4,4,''],
    ['F','双行动','角色','蓝',0,2,1,4,4,''],
    ['G','远航船员','角色','蓝',4,1,1,46,46,''],
    ['H','行动点','AP','',0,0,0,3,3,''],
  ])
  const [a,b,c,d,,,filler]=w.cards
  const [ap]=w.apCards
  const deck:Deck={...emptyDeck(w),cards:{[a.id]:1,[b.id]:2,[filler.id]:46,[ap.id]:3}}
  const base=change(deck,d,1)
  const groups={...blank,a:[a.id],b:[b.id],draw:2}
  return {db,w,deck,base,groups,a,b,c,d,ap}
}

test('49 张时比较 A/B 的精确边际、零费产能与原配，补入后只改所选张数',()=>{
  const {db,deck,base,groups,a,b,c,d,ap}=sample()
  const snapshot=structuredClone({deck,base,groups})
  assert.equal(lastCardOptions(db,base,base,groups,profile),null)
  assert.equal(lastCardOptions(db,change(deck,b,-1),base,groups,profile),null)
  const info=lastCardOptions(db,deck,base,groups,{...profile,core:[b]})!
  assert.equal(info.blocked,'')
  assert.equal(info.pool,7)
  assert.equal(info.legal,6)
  assert.equal(info.before.custom!.fraction,'1 / 588')
  // Two draws from 50 give 1225 unordered hands. Adding A creates four
  // qualifying pairs and adding B only three, even though B is in the core.
  assert.deepEqual(info.options.map(o=>o.card),[a,c,d])
  const [target,start,restore]=info.options
  assert.match(target.reason,/A 组 1 → 2/)
  assert.equal(target.after.custom!.fraction,'4 / 1225')
  assert.equal(start.after.custom!.fraction,'2 / 1225')
  assert.equal(start.after.start!.fraction,'1 / 25')
  assert.equal(restore.offColor,true)
  assert.match(restore.reason,/原方案/)
  for(const option of info.options){
    const next=change(deck,option.card,1)
    assert.deepEqual(validate(db,next,true),[])
    assert.equal(next.cards[ap.id],3)
    assert.deepEqual(option.after,exactPanel(db,next,groups))
    assert.equal(option.after.n,50)
  }
  assert.deepEqual({deck,base,groups},snapshot)
})

test('卡池外的选择不生效，零张目标可补至一张，换牌时区分样本不足和零概率',()=>{
  const {db,deck,base,a,b,d,ap}=sample()
  const g={...blank,a:[d.id,ap.id,'missing'],draw:25,retry:true}
  const result=lastCardOptions(db,deck,base,g,profile)!
  assert.equal(result.before.custom,null)
  assert.equal(result.options[0].card,d)
  assert.equal(result.options[0].after.custom!.fraction,'1 / 1')
  assert.equal(result.options[1].after.custom!.fraction,'0 / 1')
  const impossible={...blank,a:[a.id],b:[b.id],minA:3,minB:4,draw:3}
  const blocked=lastCardOptions(db,deck,base,impossible,profile)!
  assert(blocked.options.every(o=>o.route!=='自选目标'&&o.after.custom!.favorable===0n))
})

test('搭档理由引用牌表中的具体对象，不采用截断的条件',()=>{
  const {db,deck,a,b}=sample()
  const group={source:a,kind:'点名配合' as const,targets:[b],fragment:'〈轨道信标〉',score:1,reason:'点名配合',truncated:false}
  const p={...profile,core:[a],pairs:[{from:a,to:b,keyword:'点名配合',group}]}
  const choice=lastCardOptions(db,deck,deck,blank,p)!.options.find(o=>o.route==='体系搭档')
  assert.equal(choice?.card,a)
  assert.match(choice!.reason,/B · 点名配合/)
  group.truncated=true
  assert(!lastCardOptions(db,deck,deck,blank,p)!.options.some(o=>o.route==='体系搭档'))
})

test('库存、同号、三种触发上限、AP 和无解情形均受约束',()=>{
  const triggers=['SPECIAL','FINAL','COLOR']
  const {db,w}=imported([
    ...triggers.map((t,i)=>['R'+i,'触发'+i,'角色','蓝',1,1,1,8,8,t]),
    ...triggers.map((t,i)=>['Y'+i,'额外触发'+i,'角色','蓝',0,1,1,4,4,t]),
    ['F','常规','角色','蓝',2,1,1,38,37,''],
    ['Z','无库存','角色','蓝',0,1,1,4,0,''],
    ['Q','唯一可选','角色','蓝',3,1,1,1,2,''],
    ['P','点数卡','AP','',0,0,0,3,3,''],
  ])
  const [r1,r2,r3,filler,one]=['R0','R1','R2','F','Q'].map(id=>w.cards.find(c=>c.sourceId===id)!)
  const deck={...emptyDeck(w),cards:{[r1.id]:4,[r2.id]:4,[r3.id]:4,[filler.id]:37}}
  const result=lastCardOptions(db,deck,deck,blank,profile)!
  assert.equal(result.legal,1)
  assert.deepEqual(result.options.map(o=>o.card),[one])
  assert.deepEqual(validate(db,change(deck,one,1),true),[])
  one.stock=0
  const none=lastCardOptions(db,deck,deck,blank,profile)!
  assert.equal(none.options.length,0)
  assert.match(none.blocked,/没有可补入/)
  const bad=change(change(deck,filler,-1),r1,1)
  const invalid=lastCardOptions(db,bad,deck,blank,profile)!
  assert.match(invalid.blocked,/修正/)
  assert.deepEqual(invalid.options,[])
})

test('按所选赛制应用亚洲限卡和印刷张数例外',()=>{
  for(const [id,qty] of [['EVA-1-004',1],['CGD-1-041',11]] as const){
    const key=id.slice(0,3)
    const db=makeCatalog([id,key+'-filler'].map(code=>[
      code,code,code,'角色','蓝',1,1,2000,1,'',[],[],[[code,'C',1]],'',
    ]),[[key,'试验','test','']])
    const w=db.works[0],[special,filler]=w.cards
    filler.maxCopies=49-qty
    const deck={...emptyDeck(w),cards:{[id]:qty,[filler.id]:49-qty}}
    const asia=lastCardOptions(db,deck,deck,blank,profile)!
    assert.equal(asia.legal,qty===1?0:1)
    const basic=lastCardOptions(db,{...deck,format:'basic'},deck,blank,profile)!
    assert.deepEqual(basic.options.map(o=>o.card),[special])
    if(qty===11)assert.deepEqual(validate(db,change(deck,special,1),true),[])
  }
})

test('跨作品真实方案核对全部可补卡号，并保留原配选项',()=>{
  const load=(name:string)=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url),'utf8'))
  const db=makeCatalog(load('cards'),load('works'))
  for(const key of ['ARK','AOT','JJK']){
    const w=db.titles.get(key)!
    const [plan]=analyze(db,w)
    const base=plan.deck!
    const removed=tally(db,base).entries.find(e=>e.card.kind!=='AP')!.card
    const deck=change(base,removed,-1)
    const report=lastCardOptions(db,deck,base,blank,plan)!
    const legal=w.cards.filter(c=>!validate(db,change(deck,c,1),true).length)
    assert.equal(report.legal,legal.length)
    assert.equal(report.options.length,Math.min(3,legal.length))
    assert.equal(new Set(report.options.map(o=>o.card.id)).size,report.options.length)
    assert(report.options.some(o=>o.card===removed))
    for(const item of report.options){
      assert(legal.includes(item.card))
      assert(item.reason)
      assert.equal(item.card.series,key)
      assert.deepEqual(item.after,exactPanel(db,change(deck,item.card,1),blank))
    }
  }
})

test('大卡池不按表行截断，倒序仍能找到最后的唯一目标',()=>{
  const {db,w,deck,base,a}=sample()
  let last:Card=a
  for(let i=0;i<20000;i++){
    last={...a,id:w.id+'-more-'+i,sourceId:'M'+i}
    w.cards.push(last)
    db.byId.set(last.id,last)
  }
  const g={...blank,a:[last.id]}
  const options=()=>lastCardOptions(db,deck,base,g,profile)!
  const first=options()
  assert.equal(first.legal,20006)
  assert.equal(first.options[0].card,last)
  w.cards.reverse()
  assert.deepEqual(options(),first)
})
