import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeCatalog,displayId,validate} from '../src/cards.ts'
import {analyzeEffect,cardModel,relations,compareCard,snapshot} from '../src/model.ts'
import {targetRules,qualifies} from '../src/constraints.ts'
import {compilePool,makeWork,install} from '../src/pools.ts'
import {plansFor} from '../src/engines.ts'
import {tableText} from '../src/table.ts'
const read=(file:string)=>JSON.parse(readFileSync(new URL('../public/data/'+file+'.json',import.meta.url),'utf8'))
const db=makeCatalog(read('cards'),read('works')),w=db.titles.get('ARK')!
const card=(id:string)=>db.byId.get(id)!
test('中文解读覆盖 188 张，正文与触发区分，并保留无正文信息',()=>{
  const modeled=w.cards.map(cardModel)
  assert.equal(modeled.length,188)
  assert.equal(modeled.filter(m=>m.text).length,174)
  assert.equal(modeled.filter(m=>m.trigger.description).length,146)
  for(const c of w.cards){
    const m=cardModel(c)
    assert.equal(m.source,m.text?'中文简析':'无正文')
    assert.equal(!!m.trigger.description,!!c.trigger)
    assert(m.roles.length>0)
    assert.deepEqual(snapshot(w,c).attributes,c.traits)
    assert.equal(snapshot(w,c).id,c.id)
  }
  assert(['仅参数','索引线索'].includes(cardModel(db.titles.get('AOT')!.cards[0]).source))
})
test('否定、时机、效果正文互不冒充，三档移除区条件可独立提取',()=>{
  const a=cardModel(card('ARK-1-042'))
  assert(a.roles.includes('防守'))
  assert(!a.roles.includes('压制'))
  const stage=cardModel(card('ARK-2-051'))
  for(const n of [3,6,9])assert(stage.conditions.some(t=>t.includes('满 '+n+' 张')))
  const support=cardModel(card('ARK-1-061'))
  assert(support.traits.includes('罗德岛制药'))
  assert(support.roles.includes('检索'))
  const detail=cardModel(card('ARK-1-064'))
  assert(detail.names.includes('阿米娅'))
  assert.equal(detail.rules[0].owner,'对方')
  assert(!detail.rules[0].candidate)
})
test('凯尔希的收回和展开使用不同目标，不把目标消耗视为额外支付',()=>{
  const c=card('ARK-1-048')
  const m=cardModel(c)
  assert.equal(m.rules.length,2)
  assert.equal(m.rules[0].tests[0].op,'≤')
  assert(m.rules[1].candidate)
  const eligible=w.cards.filter(c=>qualifies(c,m.rules[1]))
  assert(eligible.some(c=>c.id==='ARK-1-060'))
  assert(eligible.every(c=>c.ap===1&&c.color==='蓝'&&c.bp===4500&&c.kind==='角色'))
  assert(!m.costs.some(t=>t.includes('AP')))
  assert(m.costs.some(t=>t.includes('手牌')))
  assert(!m.roles.includes('回收'))
  assert(relations(w,c).some(r=>r.target.id==='ARK-1-060'))
  assert(compareCard(w,c).count>=2)
})
test('属性条件提取支持英文、数字后缀，排除战力增减值',()=>{
  assert.deepEqual(targetRules('使自身 BP +1000，让对方 BP -1500。'),[])
  assert.deepEqual(targetRules('己方 BP 3000 以下的角色获得强化。')[0].tests,[{stat:'bp',op:'≤',n:3000}])
  assert.equal(targetRules('让对手 BP≥4500 的角色休息。')[0].tests[0].op,'≥')
  assert.equal(targetRules('从手牌登场 1 名黄色 0 费角色。')[0].color,'黄')
})
test('自定义卡效原文、单独触发说明、特征和点名关系可搜索且同组构筑有效',()=>{
  const rows=Array.from({length:18},(_,i)=>({作品:'新纪元',卡号:'F-'+i,费用:i%5,颜色:'蓝',卡名:'引导者'+i,
    特征:i%2?'夜鹰':'远征队',效果:i===0?'若己方有〈引导者1〉，则抽 1 张牌。':i===1?'退场时，检索同伴。':'自己场上的所有角色不会退场。',
    触发:i===1?'GET':'',触发说明:i===1?'可把这张牌加入手牌。':''}))
  const result=compilePool(db,tableText(JSON.stringify(rows)))
  assert.equal(result.total,18)
  const work=install(db,result.groups[0])
  const [first,second,third]=work.cards
  assert.equal(first.effect,rows[0].效果)
  assert.equal(second.extraTrigger,rows[1].触发说明)
  assert(second.keywords.includes('退场时'))
  assert(!second.keywords.includes('压制'))
  assert.equal(cardModel(first).source,'导入原文')
  assert.equal(displayId(relations(work,first)[0].target),'F-1')
  assert(!cardModel(third).roles.includes('压制'))
  const plans=plansFor(db,work)
  assert(plans.length>=1)
  plans.forEach(p=>assert.deepEqual(validate(db,p.deck!,true),[]))
})
test('官方卡号导入可回填已有简析，用户效果优先且与官网卡池隔离',()=>{
  const a=compilePool(db,tableText('卡号,数量,效果\nARK-1-048,3,\nARK-1-049,2,"登场时，抽 1 张"'))
  const pool=makeWork(db,a.groups[0])
  assert.equal(pool.cards[0].effect,card('ARK-1-048').effect)
  assert.equal(cardModel(pool.cards[0]).source,'中文简析')
  assert.equal(cardModel(pool.cards[1]).source,'导入原文')
  assert.notEqual(card('ARK-1-049').effect,pool.cards[1].effect)
})


import {jointProbability} from '../src/analysis.ts'
test('联动同抽概率与小卡组逐组合枚举一致',()=>{
  for(let a=1;a<=4;a++)for(let b=1;b<=4;b++){
    const d=Array.from({length:9},(_,i)=>i<a?'A':i<a+b?'B':'X')
    let success=0,total=0
    for(let i=0;i<9;i++)for(let j=i+1;j<9;j++)for(let k=j+1;k<9;k++){
      const hand=[d[i],d[j],d[k]]
      total++
      if(hand.includes('A')&&hand.includes('B'))success++
    }
    assert(Math.abs(jointProbability(9,a,b,3)!-success/total)<1e-10)
  }
  assert.equal(jointProbability(50,0,2,7),0)
  assert.equal(jointProbability(50,2,2,50),1)
  assert.equal(jointProbability(50,2,49),null)
})
