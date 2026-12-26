import test from 'node:test'
import {strict as assert} from 'node:assert'
import {makeCatalog,displayId} from '../src/cards.ts'
import {install,compilePool} from '../src/pools.ts'
import {indexWork} from '../src/model.ts'
import {routes} from '../src/routes.ts'
import {tableText} from '../src/table.ts'
const db=makeCatalog([],[])
function list(color:string,trait:string,title:string){
  const rows=[
    ['引航',2,2000,1,'登场时，查看牌库顶 4 张，展示其中至多 1 张［特征：'+trait+'］的角色卡并加入手牌。'],
    ['号令',4,3000,1,'可从手牌让至多 1 名 BP 恰为 3500、消耗 1 AP 的'+color+'色角色以休息状态登场。'],
    ['先锋',2,3500,1,''],['重盾',3,3500,2,''],['外援',2,3500,1,''],
    ['中转',1,1000,1,'登场时，抽 1 张，再将 1 张手牌置于场外。'],
    ['救援',3,3000,1,'从己方场外取至多 1 名费用不超过 2 的角色加入手牌。'],
    ['禁令',1,1000,1,'不能弃置 1 张手牌。'],
    ['限制',1,1000,1,'可将手牌中 1 张费用至少为 3 的牌置于场外。'],
    ['敌方动作',1,1000,1,'令对方弃置 1 张手牌。'],
  ].map(([卡名,费用,BP,AP,效果],n)=>({作品:title,卡名,费用,BP,AP,效果,卡号:'X'+n,颜色:color,特征:n===4?'散兵':trait}))
  return rows
}
test('两张牌共享目标需取条件交集，按作品隔离，限制弃牌不能成为通用供给',()=>{
  const r=compilePool(db,tableText(JSON.stringify([...list('红','航海','星海'),...list('黄','调查','无声')])))
  assert.equal(r.groups.length,2)
  for(const b of r.groups){
    const w=install(db,b)
    const gs=routes(w.cards,indexWork(w).groups)
    const a=gs.find(g=>g.from.name==='引航'&&g.use.name==='号令')
    assert.ok(a)
    assert.deepEqual(a.choices.map(displayId),['X2'])
    assert(gs.some(g=>g.from.name==='中转'&&g.use.name==='救援'))
    assert(!gs.some(g=>['禁令','限制','敌方动作'].includes(g.from.name)))
    assert(gs.every(g=>[g.from,g.use,...g.choices].every(c=>c.series===w.id)))
  }
})
