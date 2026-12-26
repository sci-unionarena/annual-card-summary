import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {allTargetRules,targetRules,targetKey,qualifies,matchesThreshold} from '../src/constraints.ts'
import {makeCatalog,type Card} from '../src/cards.ts'
const c=(patch:Partial<Card>={}):Card=>({
  id:'Q-01',name:'远行者',original:'Voyager',series:'EX',kind:'角色',cost:2,ap:1,bp:3500,color:'蓝',
  traits:['航路','飞行'],gen:1,keywords:[],trigger:'',prints:[],match:'',...patch
})
const rules=allTargetRules
test('费用、BP、AP、颜色及多项特征必须在同一张卡上同时满足',()=>{
  const list=rules('从己方场外选 1 张费用不超过 2，BP 3000 以上、消耗 1 AP 的蓝色【特征：航路】且具有［特征：飞行］的角色卡。')
  assert.equal(list.length,1)
  const [r]=list
  assert.equal(r.zone,'场外')
  assert.equal(r.specificity,6)
  assert.deepEqual(r.traits,['航路','飞行'])
  assert.deepEqual(r.tests,[{stat:'cost',op:'≤',n:2},{stat:'bp',op:'≥',n:3000},{stat:'ap',op:'=',n:1}])
  assert(qualifies(c(),r))
  for(const patch of [{cost:3},{kind:'事件' as const},{bp:2500},{ap:2},{color:'黄' as const},{traits:['航路']},{traits:['飞行']}])
    assert(!qualifies(c(patch),r))
})
test('繁体异体、全角数字、千分位与含点名的牌库顶连句',()=>{
  const [r]=rules('從自己的牌庫頂翻開７張牌。展示其中一張藍色、費用為 2 以下、ＢＰ ３，０００ 以上、消耗１ ＡＰ 的［特徵：飛行］角色，不能選〈敵軍〉。')
  assert.equal(r.top,7);assert.equal(r.zone,'牌库')
  assert.equal(r.owner,'己方')
  assert.deepEqual(r.excludedNames,['敌军'])
  assert(qualifies(c(),r))
  assert(!qualifies(c({name:'敌军'}),r))
  assert(!qualifies(c({name:'敵軍'}),r))
  assert.equal(targetKey('羅德島製藥'),targetKey('罗德岛制药'))
  const [r2]=rules('查看牌库顶十二张，展示其中一张【特征：航路】。')
  assert.equal(r2.top,12)
  assert.equal(r2.tests.length,0)
  assert(qualifies(c(),r2))
  assert(qualifies(c({kind:'场地'}),r2))
  assert(!qualifies(c({kind:'AP'}),r2))
})
test('牌名文字中的费用颜色和特征名称不泄漏到属性条件',()=>{
  const [r]=rules('从己方场外取 1 张〈蓝色 3 费〉加入手牌。')
  assert.equal(r.color,'');assert.deepEqual(r.tests,[])
  assert(qualifies(c({name:'蓝色3费',cost:4,color:'红'}),r))
  assert(!qualifies(c({name:'蓝色3费·新'}),r))
  const [n]=rules('若有〈Voyager〉则抽1张。')
  assert(qualifies(c(),n))
  const [raid]=rules('突袭〈远行者〉')
  assert(qualifies(c(),raid))
  assert(!qualifies(c({kind:'事件'}),raid))
})
test('名称含和卡名等于分别按包含或严格相等查找',()=>{
  const [a]=rules('若己方场上有名称含「塔露拉」的角色，再抽 1 张。')
  const [b]=rules('若己方场上有名称为「塔露拉」的角色，再抽 1 张。')
  assert.equal(a.containsName,true);assert.match(a.show,/名称含/)
  assert(qualifies(c({name:'斗士塔露拉'}),a))
  assert(!qualifies(c({name:'斗士塔露拉'}),b))
  assert(!qualifies(c({name:'斗士'}),a))
})
test('排除目标与正向属性联合核对',()=>{
  const [r]=rules('选择己方场上除〈甲〉以外、BP 至少 3000 的蓝色角色。')
  assert.deepEqual(r.names,[])
  assert.deepEqual(r.excludedNames,['甲'])
  assert(qualifies(c(),r))
  assert(!qualifies(c({name:'甲'}),r))
  const [s]=rules('从场外将费用不超过3，且并非〈乙〉的蓝色角色加入手牌，不能选〈丙〉。')
  assert.deepEqual(s.excludedNames,['乙','丙'])
  assert(qualifies(c(),s))
  assert(!qualifies(c({name:'乙'}),s))
  assert(!qualifies(c({name:'丙'}),s))
  const [t]=rules('选择己方费用不高于3的非红色角色，不含［特征：飞行］。')
  assert.deepEqual(t.excludedTraits,['飞行'])
  assert.deepEqual(t.excludedColors,['红'])
  assert(!qualifies(c(),t))
  assert(qualifies(c({traits:['航路']}),t))
})
test('己方前提与对方目标、手牌与场外取用、反向收回与新登场分离',()=>{
  const [a,b]=rules('若己方有〈远行者〉，则使对方BP 3000以下的角色退场。')
  assert(qualifies(c(),a))
  assert.equal(b.owner,'对方')
  assert(!qualifies(c({bp:3000}),b))
  const [x,y]=targetRules('将己方场上 1 名费用不超过3的角色收回手牌后，可从手牌让至多1名BP 4500、消耗1AP的蓝色角色登场。')
  assert.equal(x.zone,'场上');assert.equal(y.zone,'手牌')
  assert.equal(x.tests.length,1);assert.equal(y.tests.length,2)
  assert(qualifies(c(),x));assert(!qualifies(c(),y))
  assert(qualifies(c({bp:4500,cost:5}),y))
  const [z]=rules('从己方手牌或场外选至多 2 张费用不超过 2、消耗 1 AP 的蓝色角色卡，让其休息登场或进行突袭。')
  assert.equal(z.zone,'手牌或场外')
  assert(qualifies(c(),z))
})
test('禁止、对方、可选分支和多目标不作为无条件的己方候选',()=>{
  for(const s of [
    '选择敌方前线 BP≥3000 的角色','若对手场上有〈远行者〉，抽牌。',
    '查看对方的牌库顶 5 张，展示其中一张【特征：航路】。',
    '己方没有〈远行者〉时，抽 1 张。','不能从手牌选择〈远行者〉。','不能突袭〈远行者〉。',
    '选择己方费用2或费用3的角色。','己方蓝色或红色角色。','从手牌选择［特征：航路］或〈远行者〉。',
    '选择己方 1 名 2 费角色和 1 名 BP 3500 的角色。','己方场上 BP 最高的［特征：航路］角色。',
    '选择己方费用不低于 3 且低于 2 的角色。','己方场上〈远行者〉以外。','己方的［特征：航路］角色不可作为目标。',
  ]){
    assert(!rules(s).some(r=>r.candidate),s)
  }
})
test('变化量和发动代价不成为 BP 或 AP 门槛',()=>{
  for(const s of ['支付 1 AP，可令己方角色 BP +1000。','消耗 1 AP 后从手牌登场角色。','手牌中的本卡少消耗 1 AP。','己方角色 BP 上升 500。','选择己方角色并提高 500 BP。','己方角色增加 1000 BP。','敌方角色 BP −1500。','激活 1 张 AP 卡。']){
    assert.deepEqual(targetRules(s),[],s)
  }
  const [r]=targetRules('【消耗 1 AP】从手牌登场 1 名黄色 0 费角色。')
  assert.deepEqual(r.tests,[{stat:'cost',op:'=',n:0}])
  assert.equal(r.color,'黄')
  const [s]=targetRules('支付 AP 1，令己方场上 1 名 BP 3000 以上的角色本回合 BP +1000。')
  assert.deepEqual(s.tests,[{stat:'bp',op:'≥',n:3000}])
})
test('费用区间、数值比较与原始 BP 筛选',()=>{
  for(const part of ['费用1至3','费用不低于1且不超过3','1费以上、3费以下']){
    const [r]=targetRules('己方'+part+'、原始 BP 高于 3000 的角色。')
    assert(qualifies(c(),r),part)
    assert(!qualifies(c({cost:4}),r),part)
    assert(!qualifies(c({cost:0}),r),part)
    assert(!qualifies(c({bp:3000}),r),part)
  }
  assert(matchesThreshold(2,{n:3,stat:'cost',op:'<'}))
  assert(!matchesThreshold(2,{n:3,stat:'cost',op:'>'}))
})
test('实卡简析覆盖独立回收、联合费用、卡名排除和检索深度',()=>{
  const read=(file:string)=>JSON.parse(readFileSync(new URL('../public/data/'+file+'.json',import.meta.url),'utf8'))
  const db=makeCatalog(read('cards'),read('works')),work=db.titles.get('ARK')!
  const use=(id:string)=>rules(db.byId.get('ARK-'+id)!.effect!)
  assert.equal(use('1-048').length,2)
  for(const [id,depth,name] of [['1-052',5,'博士'],['1-075',5,'德克萨斯']] as const){
    const [r]=use(id)
    const pool=work.cards.filter(c=>qualifies(c,r))
    assert.equal(r.top,depth);assert.equal(r.zone,'牌库')
    assert(pool.length>0)
    assert(!pool.some(t=>t.name===name))
    assert(r.excludedNames.includes(name))
  }
  assert.equal(use('1-047')[0].top,7)
  assert.equal(use('1-047')[1].top,undefined)
  const [r]=use('1-061')
  assert.equal(r.top,4);assert.deepEqual(r.traits,['罗德岛制药'])
})


test('逗号后的选择动作沿用明确取用区域和归属',()=>{
  const [a]=rules('从场外，选取 1 名蓝色 2 费角色加入手牌。')
  const [b]=rules('从对手手牌中，选择 1 张蓝色角色卡。')
  assert.equal(a.zone,'场外')
  assert(qualifies(c(),a))
  assert.equal(b.zone,'手牌')
  assert.equal(b.owner,'对方')
  assert(!qualifies(c(),b))
})
