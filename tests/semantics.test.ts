import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {makeCatalog,type Card} from '../src/cards.ts'
import {compilePool,makeWork,keywordList} from '../src/pools.ts'
import {extractClause,analyzeEffect,cardModel} from '../src/model.ts'
const read=(file:string)=>JSON.parse(readFileSync(new URL('../public/data/'+file+'.json',import.meta.url),'utf8'))
const db=makeCatalog(read('cards'),read('works'))
function input(effect:string,keywords='',trigger='',extra='',id='TEST-1'){
  const r=compilePool(db,[{name:'术语测试',rows:[['卡号','卡名','费用','效果','关键词','触发','触发说明'],[id,'甲',1,effect,keywords,trigger,extra]]}])
  assert.deepEqual(r.problems,[])
  const c=makeWork(db,r.groups[0]).cards[0]
  return {c,m:cardModel(c)}
}
test('牌差方向和付款不被原始关键词或旧卡表覆盖',()=>{
  const text='登场时，对手抽 1 张牌，我方不能抽牌。'
  const {c,m}=input(text,'抽卡 / 强化 / 突袭 / 自订标识','','','ARK-1-048')
  assert.equal(m.text,text)
  assert.deepEqual(c.keywords.sort(),['登场时','自订标识'].sort())
  assert.equal(m.operations[0].owner,'对方')
  assert.equal(m.operations[0].direction,'不利')
  assert.equal(m.operations[1].negated,true)
  for(const suspicious of [c,{...c,keywords:['抽牌','充能','强化','突袭']}]){
    const model=analyzeEffect(suspicious)
    assert(!model.roles.some(k=>['抽牌','强化','充能','突袭'].includes(k)))
    assert(!model.practice.skill.includes('补给'))
  }
})
test('否定、对方获益、双方一起抽及条件抽牌均不加抽牌标签',()=>{
  for(const text of ['我方不能抽1张。','敌方可以抽一张。','对手可抽 2 张牌。','我方本轮不得抽卡。','對方抽１張卡片。','己方无法再抽取 1 张卡。','对手抽牌时，己方 BP +500。','双方各抽 1 张牌。','Our opponent draws 2 cards.','You cannot draw cards.']){
    const {c,m}=input(text,'抽卡')
    assert(!m.roles.includes('抽牌'),text)
    assert(!c.keywords.includes('抽卡'),text)
  }
  const {m}=input('对手抽牌时，我方可抽 1 张。')
  assert.deepEqual(m.operations.map(o=>[o.owner,o.phase]),[['对方','条件'],['己方','结算']])
  assert(m.roles.includes('抽牌'))
  assert.equal(m.operations.at(-1)?.optional,true)
})
test('实际支付、后续弃牌和目标的消耗 AP 分开',()=>{
  const {m}=input('【启动主要】【支付1 AP】【将1张手牌置于场外】抽 2 张，再弃 1 张手牌。')
  assert.deepEqual(m.operations.map(o=>[o.kind,o.phase]),[['支付','代价'],['弃牌','代价'],['抽牌','结算'],['弃牌','结算']])
  assert.equal(m.costs.length,2)
  assert(m.roles.includes('抽牌'))
  assert(!m.roles.includes('弃牌'))
  const follow=input('登场时，抽1张牌并弃置1张手牌。').m
  assert.equal(follow.costs.length,0)
  assert.equal(follow.operations.at(-1)?.direction,'不利')
  assert.deepEqual(input('从手牌选择至多1名消耗1 AP 的蓝色角色休息登场。').m.costs,[])
  assert.deepEqual(input('选择费用 1 以下、消耗 1 AP 的角色。').m.costs,[])
  assert(input('需弃 1 张手牌才可发动，抽 2 张。').m.costs.length)
  assert(!input('不得弃置手牌。').m.costs.length)
})
test('激活状态修饰目标，休息状态作条件，控制动作与不利动作相反',()=>{
  const state=input('若对方场上有2名休息角色，抽 1 张牌。').m
  assert.equal(state.operations[0].phase,'条件')
  assert(!state.roles.includes('控场'))
  assert(state.roles.includes('抽牌'))
  const rest=input('启动主要，每回合 1 次，令己方激活的2名角色休息，抽 2 张。').m
  assert(!rest.roles.includes('激活'))
  assert(rest.costs.some(x=>x.includes('休息')))
  const stop=input('选择敌方前线1名角色，令其休息。该角色下次无法激活。').m
  assert(stop.roles.includes('控场'))
  assert(!stop.roles.includes('激活'))
  assert.equal(stop.costs.length,0)
  assert.equal(stop.operations.at(-1)?.owner,'对方')
  assert(!input('己方角色休息。').m.roles.includes('控场'))
})
test('数值操作体现敌我方向，退场时与不会退场都不属于退场收益',()=>{
  const mixed=input('敌方角色 BP +1000。己方角色 BP −500。').m
  assert(!mixed.roles.some(k=>['强化','削弱'].includes(k)))
  assert(mixed.operations.every(o=>o.direction==='不利'))
  const win=input('选择对方前线 1 名角色，令其 BP -1500。选择己方角色，使其 BP +500。').m
  assert(win.roles.includes('强化')&&win.roles.includes('削弱'))
  const shield=input('自己场上的角色不会退场。退场时，抽 1 张。').m
  assert(shield.roles.includes('防守'))
  assert(!shield.roles.includes('压制'))
  assert(!keywordList('我方不能令对手角色退场。').includes('压制'))
  assert(keywordList('令对手角色退场。').includes('压制'))
})
test('独立触发说明及正文内嵌触发不冒充主动能力',()=>{
  const text='登场时，己方角色 BP +500。'
  const {m}=input(text,'抽卡','DRAW','抽 1 张牌。')
  assert(!m.roles.includes('抽牌'))
  assert(m.trigger.roles.includes('抽牌'))
  assert(m.trigger.operations[0].kind==='抽牌')
  const raw=text+'\n【触发】抽 1 张牌。'
  const inline=input(raw)
  assert.equal(inline.c.effect,raw)
  assert.equal(inline.m.text,raw)
  assert(!inline.c.keywords.includes('抽卡'))
  assert(!inline.m.roles.includes('抽牌'))
  assert(inline.m.trigger.roles.includes('抽牌'))
  const adverse=input('','','','对手抽1张牌。')
  assert.equal(adverse.c.trigger,'')
  assert(!adverse.m.trigger.roles.includes('抽牌'))
  assert.equal(adverse.m.trigger.operations[0]?.direction,'不利')
})
test('代词歧义、双方及不确定的条件操作保留复核标志',()=>{
  assert(extractClause('令其休息。').review)
  assert(input('双方各抽 1 张。').m.review)
  assert(!input('若对手有〈抽牌机〉，使对方1名角色退场。').m.roles.includes('抽牌'))
  assert(!input('我方不能抽卡。','抽卡').m.roles.includes('抽牌'))
})
test('已核对卡池保留全部原句与触发，不会将对方主语纳入己方抽牌',()=>{
  for(const c of db.titles.get('ARK')!.cards){
    const m=cardModel(c)
    assert.equal(m.text,c.effect||'')
    assert.equal(m.trigger.description,c.extraTrigger||'')
    for(const o of m.operations)if(o.kind==='抽牌'&&o.owner==='对方'&&!o.negated)assert.notEqual(o.direction,'收益')
    assert.deepEqual(m.clauses.flatMap(c=>c.operations),m.operations)
  }
  const doctor=cardModel(db.byId.get('ARK-1-048')!)
  assert(doctor.costs.some(t=>t.includes('手牌')))
  assert(!doctor.costs.some(t=>t.includes('AP')))
  assert(doctor.roles.includes('展开'))
  assert(doctor.roles.includes('抽牌'))
})

test('与自身战斗的角色失去冲击，影响对方且没有给己方添加爆发',()=>{
  for(const id of ['ARK-1-001','ARK-1-053','ARK-1-083','ARK-2-018']){
    const m=cardModel(db.byId.get(id)!)
    const loss=m.operations.find(o=>o.kind==='爆发'&&o.negated)
    assert.equal(loss?.owner,'对方',id)
    assert.equal(loss?.direction,'收益',id)
    assert(m.roles.includes('防守'))
    assert(!m.roles.includes('爆发'))
  }
  assert.deepEqual(input('本回合从手牌使用的下一张卡少消耗 1 AP。').m.costs,[])
  assert(!input('敌方角色休息。').m.roles.includes('控场'))
  assert(!input('我方激活或休息。').m.costs.length)
})
