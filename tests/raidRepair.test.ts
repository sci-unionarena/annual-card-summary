import test from 'node:test'
import assert from 'node:assert/strict'
import {change,emptyDeck,makeCatalog,tally,validate} from '../src/cards.ts'
import {compilePool,install} from '../src/pools.ts'
import {gradeDeck} from '../src/quality.ts'
import {raidRepair} from '../src/raidRepair.ts'

function fixture(stock=3,color='蓝',trigger='',cost=0,gen=1){
  const db=makeCatalog([],[])
  const pool=compilePool(db,[{name:'星航',rows:[
    ['卡号','卡名','费用','颜色','效果','产能','触发','同号上限','库存'],
    ['p1','流光',4,'蓝','突袭〈初星〉',1,'',4,4],
    ['p2','初星',cost,color,'',gen,trigger,4,stock],
    ['p3','启航',0,'蓝','',1,'',4,4],
    ['p4','星网',3,'蓝','',1,'',40,40],
    ['p5','终点',4,'蓝','',1,'COLOR',4,4]
  ]}])
  assert.deepEqual(pool.problems,[])
  const work=install(db,pool.groups[0])
  const [card,base,donor,other,limited]=work.cards
  const d={...emptyDeck(work),cards:{[card.id]:3,[donor.id]:4,[other.id]:39,[limited.id]:4}}
  assert.deepEqual(validate(db,d,true),[])
  const plan={core:[card],members:[card,donor]}
  return {db,card,base,donor,d,plan}
}

test('同色同费备用调整保留原始牌表、既有卡号、费用曲线和起手产能，提示体系张数变化',()=>{
  const {db,card,base,donor,d,plan}=fixture()
  const original=structuredClone(d)
  const result=raidRepair(db,d,card,plan)!
  assert(result)
  assert.deepEqual(original,d)
  assert.equal(result.add,base)
  assert.equal(result.remove,donor)
  assert.equal(result.qty,2)
  assert.equal(result.themeDelta,-2)
  const after=result.deck
  assert.equal(after.cards[base.id],2)
  assert.equal(after.cards[donor.id],2)
  assert.deepEqual(validate(db,after,true),[])
  assert.deepEqual(tally(db,after).powers,tally(db,d).powers)
  assert.equal(tally(db,after).producers,tally(db,d).producers)
  assert.equal(gradeDeck(db,d,'蓝').missingBases,1)
  assert.equal(gradeDeck(db,after,'蓝').missingBases,0)
  assert.equal(raidRepair(db,after,card,plan),null)
  assert.equal(raidRepair(db,d,card,{...plan,core:[donor]}),null)
  assert.equal(raidRepair(db,change(d,donor,-1),card,plan),null)
})
test('库存、颜色、限触发、费用与产能条件不能被底座建议绕过',()=>{
  const a=fixture(1)
  assert.equal(raidRepair(a.db,a.d,a.card,a.plan)?.qty,1)
  for(const {db,card,d,plan} of [fixture(0),fixture(4,'黄'),fixture(4,'蓝','COLOR'),fixture(3,'蓝','',1),fixture(3,'蓝','',0,0)]){
    assert.equal(raidRepair(db,d,card,plan),null)
  }
})
