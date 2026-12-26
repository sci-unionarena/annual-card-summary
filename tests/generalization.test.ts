import test from 'node:test'
import assert from 'node:assert/strict'
import {makeCatalog,displayId,limitOf,validate,capacity,type Card,type Catalog,type Work} from '../src/cards.ts'
import {compilePool,install} from '../src/pools.ts'
import {indexWork} from '../src/model.ts'
import {plansFor,themes} from '../src/engines.ts'
import {research} from '../src/research.ts'
import {jointProbability} from '../src/analysis.ts'

// A blank catalog makes the tests independent of official data, curated names,
// work codes and the demonstration spreadsheet. The repeated IDs are deliberate.
const header=['作品','卡号','卡名','类型','颜色','费用','消耗AP','BP','产能','特征','效果','触发','持有数量']
const english=['Series','Card ID','Card Name','Type','Color','Cost','AP','BP','Gen','Traits','Effect','Trigger','Owned']
type Row=(string|number)[]
const id=(i:number)=>'Q-'+String(i).padStart(2,'0')
const variants=[
  {series:'灯海绘卷',color:'绿',bp:3500,ap:1,zone:'手牌',trait:'航图师',name:'守望者'},
  {series:'钟楼来信',color:'黄',bp:4000,ap:2,zone:'场外',trait:'铜铃会',name:'投递员'},
  {series:'群山漫游',color:'紫',bp:5000,ap:1,zone:'手牌',trait:'远峰队',name:'向导'},
]
function sheet(config:typeof variants[number],traits=true):Row[]{
  const {series,color,bp,ap,zone,trait,name}=config
  const target='BP '+bp+'、消耗 '+ap+' AP 的'+color+'色角色'
  // Source cards need a very specific shared set of targets, not a work name
  // or one particular value of BP. The adjacent decoys each fail one check.
  const action='从己方'+zone+'选至多 1 名'+target+'，让其以休息状态登场。'
  const rows=Array.from({length:24},(_,i):Row=>{
    const kind=i===8?'事件':i===21?'场地':i>=22?'事件':'角色'
    const power=[5,6,7,8].includes(i)?bp:i===9?bp-500:1000+500*(i%4)
    const price=(i===5||i===6||i===8||i===9)?ap:i===7?3-ap:1
    const cost=i<2?2:i<=4?0:i<=9?4:i%6
    const effect=i===0?'登场时，'+action:i===1?'启动主要，每回合 1 次，'+action:
      i===2?'令对手前线的〈信使〉退场。':i===3?'若己方场上有〈信使〉，抽 1 张。':
      i===4?'对方抽 1 张。':i===10?'突袭〈信使〉后激活。':i===19?'退场时，抽 1 张。':''
    const label=i===5||i===6||i===8||i===11?'信使':i===7?'信使长':name+i
    return [series,id(i),label,kind,color,cost,price,power,kind==='角色'?1:0,traits&&i<10?trait:'',effect,'',i===5?1:i===6?2:4]
  })
  rows.push([series,id(24),'信使','AP',color,0,0,0,0,'','','',3])
  return rows
}
function load(rows:Row[],heads=header,db=makeCatalog([],[])){
  const result=compilePool(db,[{name:'并表',rows:[heads,...rows]}])
  assert.deepEqual(result.problems,[])
  const works=result.groups.map(b=>install(db,b))
  return {result,db,works}
}
const sorted=(cs:Card[])=>cs.map(displayId).sort()
function lookup(w:Work,num:number){return w.cards.find(c=>displayId(c)===id(num))!}
function targets(w:Work,num:number){
  return [...new Set(indexWork(w).groups.get(lookup(w,num))!.flatMap(g=>sorted(g.targets)))].sort()
}
function verify(db:Catalog,w:Work){
  const plans=plansFor(db,w)
  assert.ok(plans.length,w.name)
  for(const p of plans){
    assert.ok(p.deck&&p.stats&&p.quality,w.name+' must produce a complete deck')
    assert.equal(p.deck.series,w.id)
    assert.deepEqual(validate(db,p.deck,true),[])
    assert.equal(p.stats.total,50)
    assert.equal(p.stats.ap,0)
    for(const {card,qty} of p.stats.entries){
      assert(w.cards.includes(card))
      assert.equal(card.series,w.id)
      assert(qty>0&&qty<=limitOf(card,p.deck.format))
      assert(qty<=card.stock!)
      assert.equal(p.quality.reasons[card.id].qty,qty)
    }
    for(const {from,to} of p.pairs){
      assert(w.cards.includes(from)&&w.cards.includes(to))
      assert(p.deck.cards[from.id]&&p.deck.cards[to.id])
    }
  }
  return plans
}
function normalized(db:Catalog,w:Work){
  return verify(db,w).map(p=>({
    category:p.category,profile:p.profile,core:sorted(p.members),
    slots:p.stats!.entries.map(({card,qty})=>[displayId(card),qty]).sort(),
    edges:p.pairs.map(({from,to})=>[displayId(from),displayId(to)]).sort(),
  }))
}
test('同一张表中三部作品复用编号、卡名和 AP 名，组牌及所有联动严格按作品隔离',()=>{
  const {db,result,works}=load(variants.flatMap(v=>sheet(v)))
  assert.equal(result.total,3*25)
  assert.equal(result.duplicate,0)
  assert.equal(works.length,3)
  assert.equal(new Set(works.map(w=>lookup(w,5).id)).size,3)
  for(const w of works){
    const groups=indexWork(w).groups
    assert.equal(w.cards.length,24)
    assert.equal(w.apCards.length,1)
    for(const [c,binds] of groups){
      assert.equal(c.series,w.id)
      for(const bind of binds)for(const target of bind.targets){
        assert.equal(target.series,w.id)
        assert.notEqual(target.kind,'AP')
      }
    }
    assert.deepEqual(targets(w,2),[],w.name+' 的对方目标不能变成己方联动')
    assert.deepEqual(targets(w,3),[5,6,11].map(id),w.name+' 同名三张角色，排除长名、同名事件及 AP')
    assert.deepEqual(targets(w,10),[],w.name+' 同名角色都不低于突袭卡的费用')
    verify(db,w)
  }
})
test('移除特征标签和体系字段后，独立按不同费用、BP、颜色及区域识别共享目标',()=>{
  const input=variants.flatMap(v=>sheet(v,false))
  const {db,works}=load(input)
  for(const w of works){
    assert(w.cards.every(c=>!c.traits.length&&!c.group))
    const config=variants.find(v=>v.series===w.name)!
    const groups=indexWork(w).groups
    for(const n of [0,1]){
      const source=lookup(w,n)
      const group=groups.get(source)!.find(g=>g.kind==='数值配合')
      assert.ok(group,w.name)
      assert.equal(group.rule?.zone,config.zone)
      assert.deepEqual(sorted(group.targets),[id(5),id(6)])
      assert(group.targets.every(t=>t.bp===config.bp&&t.ap===config.ap&&t.kind==='角色'&&t.color===config.color))
    }
    const {results}=themes(w.cards,groups)
    const topic=results.find(t=>t.sources)
    assert.ok(topic?.sources&&topic.partners,w.name)
    assert.deepEqual(sorted([...topic.sources]),[id(0),id(1)])
    assert.deepEqual(sorted([...topic.partners]),[id(5),id(6)])
    const deck=verify(db,w).find(p=>p.common)
    assert.ok(deck?.common,w.name)
    assert.deepEqual(sorted(deck.common.targets),[id(5),id(6)])
    const report=research(db,w)
    const p=report.plans.find(d=>d.ready&&d.common)
    assert.ok(p?.ready&&p.common,w.name)
    assert(p.common.targetCopies>0&&p.common.targetCopies<=3)
    assert.equal(p.common.joint,jointProbability(50,p.common.sourceCopies,p.common.targetCopies))
  }
})
test('调换作品、行、列顺序并换成英文表头，两次独立导入仍产生相同卡池和组牌结果',()=>{
  const data=variants.flatMap(v=>sheet(v,false))
  const reversed=data.slice().reverse().map(row=>row.slice().reverse())
  const a=load(data)
  const b=load(reversed,english.slice().reverse())
  for(const w of a.works){
    const other=b.works.find(v=>v.name===w.name)!
    assert.equal(w.id,other.id)
    assert.deepEqual(normalized(a.db,w),normalized(b.db,other))
  }
})
test('连作品、人物和点名文本一起替换，按原始卡号观察到的配合关系保持不变',()=>{
  const input=sheet(variants[0],false)
  const renamed=input.map((line,i)=>{
    const row=line.slice()
    row[0]='连夜漂流'
    row[2]=String(row[2]).replaceAll('信使','舵手').replaceAll('守望者','航程'+String(i))
    row[10]=String(row[10]).replaceAll('信使','舵手')
    return row
  })
  const {db,works:[a,b]}=load([...input,...renamed])
  assert.notEqual(a.id,b.id)
  for(let i=0;i<a.cards.length;i++)assert.deepEqual(targets(a,i),targets(b,i),id(i))
  assert.deepEqual(normalized(db,a),normalized(db,b))
})
test('交换可用目标和 AP 诱饵修正实际候选，删除所有目标后不再推荐该体系',()=>{
  const data=sheet(variants[1],false)
  const altered=structuredClone(data)
  ;[altered[5][6],altered[7][6]]=[altered[7][6],altered[5][6]]
  const {db,works:[w]}=load(altered)
  assert.deepEqual(targets(w,0),[id(6),id(7)])
  const plan=verify(db,w).find(p=>p.common)
  assert.ok(plan?.common)
  assert.deepEqual(sorted(plan.common.targets),[id(6),id(7)])
  for(const i of [6,7])altered[i][12]=0
  const {works:[none]}=load(altered,header,db)
  assert.notEqual(none.id,w.id)
  const active=verify(db,none)
  assert(!active.some(p=>p.common))
  for(const p of active)assert(!p.stats!.entries.some(e=>e.card.stock===0))
})
test('并表后不得借别的作品库存补齐差一张的卡组，同号库存合并且仅改变本池版本',()=>{
  const short=sheet(variants[0],false)
  for(let i=0;i<24;i++)short[i][12]=i<12?4:i===12?1:0
  const other=sheet(variants[2],false)
  const a=load([...short,...other])
  const [incomplete,complete]=a.works
  assert.equal(capacity(incomplete.cards),49)
  assert(complete.available)
  assert(!incomplete.available)
  const report=research(a.db,incomplete)
  assert(report.plans.length>0)
  for(const p of report.plans)assert(!p.ready&&p.shortage===1)
  const extra=[...short[12]]
  const b=load([...short,extra,...other],header,a.db)
  assert.equal(b.result.duplicate,1)
  const [filled,untouched]=b.works
  assert.notEqual(filled.id,incomplete.id)
  assert.equal(untouched,complete)
  assert.equal(capacity(filled.cards),50)
  for(const p of verify(a.db,filled))assert.equal(p.deck!.cards[lookup(filled,12).id],2)
})


test('没有任何点名和特征时，仅按可用目标触发联动，不把场外与手牌误当同一个区域',()=>{
  const rows=sheet(variants[0],false)
  for(const [i,line] of rows.entries()){
    line[2]='无名工位'+i
    if(i>1)line[10]=''
  }
  const {db,works:[a]}=load(rows)
  const original=verify(db,a).find(p=>p.common)
  assert.ok(original?.common)
  assert.deepEqual(sorted(original.common.sources),[id(0),id(1)])
  rows[1][10]=String(rows[1][10]).replace('手牌','场外')
  const {works:[b]}=load(rows,header,db)
  assert.deepEqual(targets(a,0),targets(b,1))
  const bThemes=themes(b.cards,indexWork(b).groups).results
  assert(!bThemes.some(topic=>topic.sources))
  assert(!verify(db,b).some(p=>p.common))
  rows[1][10]=''
  const {works:[c]}=load(rows,header,db)
  assert(!verify(db,c).some(p=>p.common))
  assert.deepEqual(targets(c,1),[])
  assert.deepEqual(targets(c,0),[id(5),id(6)])
})

test('多色的两部原创作品各自按局部特征、检索深度和明确指名生成关联',()=>{
  const input:Row[]=[]
  const config=[
    {work:'花园档案',colors:['红','绿'],families:['暖房','夜圃'],depth:5},
    {work:'风谷公报',colors:['蓝','黄'],families:['驿路','隧道'],depth:3}
  ]
  for(const {work,colors,families,depth} of config){
    for(const [k,color] of colors.entries()){
      const family=families[k]
      for(let i=0;i<16;i++){
        const action=i===0?'查看己方牌库顶 '+depth+' 张，展示其中至多 1 张［特征：'+family+'］的角色卡并加入手牌。':
          i===1?'突袭〈值守长〉后激活。':i===2?'攻击时，令敌方〈值守长〉休息。':''
        const name=[3,4,5].includes(i)?'值守长':'小队'+i
        const price=i===1?4:i===3?0:i===4?1:i===5?4:i%5
        input.push([work,id(k*16+i),name,'角色',color,price,1,1000+price*500,1,i>=3&&i<=10?family:'',action,'',4])
      }
    }
  }
  const {db,works}=load(input)
  for(const [i,w] of works.entries()){
    const {colors,families,depth}=config[i]
    const plans=verify(db,w)
    for(const [k,color] of colors.entries()){
      const cards=w.cards.filter(c=>c.color===color)
      const groups=indexWork(w).groups
      const search=groups.get(lookup(w,k*16))!.find(g=>g.kind==='特征配合')
      assert.equal(search?.rule?.top,depth)
      assert.deepEqual(sorted(search!.targets),sorted(cards.filter(c=>c.traits.includes(families[k]))))
      assert.deepEqual(targets(w,k*16+2),[])
      const pairs=themes(cards,groups).pairs
      const raid=pairs.filter(p=>p.from===lookup(w,k*16+1))
      assert.deepEqual(sorted(raid.map(x=>x.to)),[id(k*16+3),id(k*16+4)])
      const theme=plans.find(p=>p.palette===color&&p.category==='特征'&&p.label===families[k])
      assert.ok(theme)
      assert.equal(theme.mixed,false)
      assert(theme.stats!.entries.every(e=>e.card.color===color))
      assert(theme.pairs.every(pair=>pair.from.color===color&&pair.to.color===color))
    }
  }
})


test('等价目标的 AP 与 BP 书写顺序不同，仍合并同一主题并保留整套牌的合计概率',()=>{
  const rows=sheet(variants[0],false)
  rows[1][10]='启动主要，每回合 1 次，从己方手牌选至多 1 名消耗 1 AP、BP 3500 的绿色角色，让其以休息状态登场。'
  const {db,works:[w]}=load(rows)
  const groups=indexWork(w).groups
  assert.deepEqual(targets(w,0),[id(5),id(6)])
  assert.deepEqual(targets(w,1),targets(w,0))
  const shared=themes(w.cards,groups).results.filter(t=>t.sources)
  assert.equal(shared.length,1,'能选同一批角色的两个等价谓词不应因为词序而拆开')
  assert.deepEqual(sorted([...shared[0].sources!]),[id(0),id(1)])
  assert.deepEqual(sorted([...shared[0].partners!]),[id(5),id(6)])
  const p=verify(db,w).find(p=>p.common)
  assert.ok(p?.common)
  const report=research(db,w).plans.find(d=>d.ready&&d.common)
  assert.ok(report?.ready&&report.common)
  const common=report.common
  assert.deepEqual(common.sources.map(t=>t.id).sort(),[id(0),id(1)])
  assert.equal(common.joint,jointProbability(50,common.sourceCopies,common.targetCopies))
})
