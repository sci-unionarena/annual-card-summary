import assert from 'node:assert/strict'
import {test} from 'node:test'
import {DatabaseSync} from 'node:sqlite'
import {makeCatalog,type Card} from '../src/cards.ts'
import {evidenceFor,installEvidence,type Evidence} from '../src/evidence.ts'
import {analyzeEffect,indexWork} from '../src/model.ts'
import {compilePool,install} from '../src/pools.ts'
import {tableText} from '../src/table.ts'
import {raidInfo} from '../src/quality.ts'
import {textSchema,writer,evidenceSearch} from '../scripts/text-pack.mjs'

function catalog(){
  const rows=['北途','南风','北途'].map((name,i)=>{
    const id='LAB-1-00'+(i+1)
    return [id,name,name,'角色','红',i===0?4:1,1,2000,1,i===2?'DRAW':'',[],i===0?['突袭']:[],[['A/'+id,'U',0]],'']
  })
  return makeCatalog(rows,[['LAB','北城','Lab','']])
}
function fact(label:string,start=0,end=2,owner='己方'){
  return {timings:[],actions:[label],costs:[],conditions:[],zones:[],limitations:[],keywords:[],review:false,
    evidence:[{field:'actions' as const,start,end,label,owner}]}
}
function row(c:Card):Evidence{
  const printing=c.prints[0].code
  const life=c.trigger?fact('抽牌',1,3):null
  return {id:c.id,work:c.series,name:c.name,type:c.kind,language:'jp',body:null,life,
    index:{ap:c.ap,bp:c.bp,gen:c.gen,color:c.color,cost:c.cost,triggerType:c.trigger},
    status:life?'trigger_only':'neither',detail:{printing,id:c.id,generatedEnergy:'【赤】',attribute:'-',effect:'-',
      trigger:life?'𠮷抽牌':'-',url:'https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no='+printing},
    review:[],conflicts:[],raid:null}
}
function sample(){
  const db=catalog(),items=db.all.map(row),[a,b,c]=items
  a.raid={status:'exact',targets:[b.id],lowerTargets:[b.id],sameNumber:false,labels:[b.name]}
  a.body=fact('弃牌',2,4,'对方')
  a.detail.effect='对方弃牌。 / 【レイド】〈南风〉'
  a.status='effect_only'
  return {db,a,b,c,items}
}

test('官网正文与触发独立，敌方弃牌不变成己方资源',()=>{
  const {db,items}=sample()
  assert.equal(installEvidence(db,items),3)
  const [a,b,c]=db.all.map(analyzeEffect)
  assert.equal(a.source,'官网原文')
  assert(!a.roles.includes('弃牌'))
  assert.equal(b.source,'无正文')
  assert.equal(c.text,'')
  assert.equal(c.trigger.description,'𠮷抽牌')
  assert(c.trigger.roles.includes('抽牌'))
  assert(!c.roles.includes('抽牌'))
  assert.equal(c.cues.length,0)
})
test('突袭底座使用明确卡号，未解条件禁止回落到同名猜测',()=>{
  for(const status of ['exact','partial','unresolved','conditional'] as const){
    const {db,items,a,b}=sample()
    a.raid!.status=status
    installEvidence(db,items)
    const links=indexWork(db.works[0]).groups.get(db.all[0])!
    assert.deepEqual(links.flatMap(g=>g.targets.map(c=>c.id)),status==='exact'?[b.id]:[])
    assert.deepEqual(raidInfo(db.all[0]).bases,status==='exact'?['#'+b.id]:[])
    assert(!links.some(g=>g.kind==='同名候选'))
  }
})
test('未知编号、缺行、错印刷、伪造原文位置一律整批拒绝',()=>{
  for(const mutate of [
    (a:Evidence[])=>a.pop(),
    (a:Evidence[])=>a.push(a[0]),
    (a:Evidence[])=>a[1].detail.printing='X',
    (a:Evidence[])=>a[0].body!.evidence[0].end=99,
    (a:Evidence[])=>a[0].detail.url='https://example.org/',
    (a:Evidence[])=>a[0].index.ap=0,
    (a:Evidence[])=>a[2].status='neither',
    (a:Evidence[])=>a[0].raid!.targets.push('OTHER-1-001'),
    (a:Evidence[])=>a[0].detail.effect=' ',
  ]){
    const {db,items}=sample()
    mutate(items)
    assert.throws(()=>installEvidence(db,items))
    assert.equal(evidenceFor(db.all[0]),undefined)
    assert.equal(db.all[0].effect,undefined)
  }
})
test('表格补录只继承相同记录，改写后的卡效独立分析',()=>{
  const {db,items}=sample()
  installEvidence(db,items)
  const report=compilePool(db,tableText('卡号,效果\\nLAB-1-001,\\nLAB-1-002,抽1张卡。'.replaceAll('\\n','\n')))
  assert.deepEqual(report.problems,[])
  const w=install(db,report.groups[0])
  assert.equal(evidenceFor(w.cards[0])?.id,items[0].id)
  assert.equal(evidenceFor(w.cards[1]),undefined)
  assert.equal(analyzeEffect(w.cards[1]).source,'导入原文')
})
test('分区查询和反向底座索引可用，Unicode 位置与原文一致',()=>{
  const {a,b,c,items}=sample()
  Object.assign(a,{references:[{section:'effect',mode:'name',label:'南风',side:'unknown',
    excluded:false,static:false,risks:[],start:14,end:16,targets:[b.id],sameNumber:false}]})
  Object.assign(c.life!,{numbers:[{kind:'抽牌',op:'=',value:1,unit:'张',start:1,end:5}]})
  c.detail.trigger='𠮷抽牌1张'
  const sql=new DatabaseSync(':memory:')
  try{
    sql.exec(`CREATE TABLE cards(revision INTEGER,code TEXT,work TEXT,family TEXT,name TEXT,original TEXT,type TEXT,color TEXT,cost INTEGER,ap INTEGER,bp INTEGER,energy INTEGER,traits TEXT,trigger_type TEXT,PRIMARY KEY(revision,code));
      CREATE VIEW current_cards AS SELECT * FROM cards;`+textSchema)
    for(const t of items)sql.prepare("INSERT INTO cards(revision,code,work,family,name,original) VALUES(1,?,'北城','LAB',?,?)").run(t.id,t.name,t.name)
    const put=writer(sql,1)
    items.forEach(put)
    assert.equal(evidenceSearch(sql,'body','抽牌').total,0)
    assert.equal(evidenceSearch(sql,'trigger','抽牌','LAB').total,1)
    assert.equal(evidenceSearch(sql,'trigger','抽牌','其他').total,0)
    assert.equal(evidenceSearch(sql,'body','弃牌').items[0].code,a.id)
    assert.equal(evidenceSearch(sql,'base',b.id)[0].code,a.id)
    assert.equal(evidenceSearch(sql,'refs',b.id).items[0].source,a.id)
    assert.equal(evidenceSearch(sql,'number','抽牌=1').items[0].excerpt,'抽牌1张')
    assert.equal(evidenceSearch(sql,'number','抽牌<=1').total,0)
    assert.equal(evidenceSearch(sql,'text',c.detail.printing)[0].id,c.id)
    assert.equal(evidenceSearch(sql,'coverage')[0].neither,1)
    assert.equal(sql.prepare("SELECT excerpt FROM mentions WHERE section='触发'").get()!.excerpt,'抽牌')
  }finally{sql.close()}
})

test('练习技能使用己方资源或对方受影响动作，忽略引用、触发动作和错误的归属',async()=>{
  const {mappedSkill,practiceSignal}=await import('../src/battle.ts')
  for(const [owner,label,expected] of [
    ['己方','抽牌','补给'],['对方','抽牌',null],['己方','退场',null],['对方','退场','压制'],
    ['己方','查看牌库顶','侦察'],['己方','增加产能','充能'],['对方','增加产能',null],
    ['对方','转为休息','压制'],['对方','BP下降','压制']
  ] as const){
    const {db,items,a,b}=sample()
    for(const r of [a,b]){
      r.body=fact(label,0,label.length,owner)
      r.detail.effect=label
      r.status='effect_only'
    }
    b.body!.evidence[0].scope='引用'
    installEvidence(db,items)
    const [main,quoted,life]=db.all
    assert.equal(practiceSignal(main)?.skill??null,expected)
    assert.equal(mappedSkill(main),expected??'突进')
    assert.equal(practiceSignal(quoted),undefined)
    assert.equal(practiceSignal(life),undefined)
  }
})

test('模型拆解与实战共用原对象和正文证据，不能让索引关键词覆盖已识别动作',async()=>{
  const {db,items,a}=sample()
  a.detail.effect='抽牌'
  a.body=fact('抽牌')
  installEvidence(db,items)
  const {mappedSkill}=await import('../src/battle.ts')
  const main=db.all[0]
  assert.equal(mappedSkill(main),'补给')
  assert.equal(analyzeEffect(main).practice.skill,'补给')
  assert.notEqual(mappedSkill({...main}),mappedSkill(main))
})

test('独立加号为零基础，带颜色的加号只计固定部分，不识别的输入不默认为一',async()=>{
  const {readEnergy}=await import('../src/energy.ts')
  for(const icon of ['【+】','[＋]'])assert.deepEqual(readEnergy(icon),{count:0,color:'',variable:true})
  assert.deepEqual(readEnergy('【緑緑+】'),{count:2,color:'绿',variable:true})
  assert.deepEqual(readEnergy('【赤3】'),{count:3,color:'红',variable:false})
  assert.deepEqual(readEnergy('－'),{count:0,color:'',variable:false})
  for(const icon of ['','+','【+】【緑】','【绿+】?','【蓝5】','【未知】'])assert.equal(readEnergy(icon),null)
})

test('产能对照必须对应同号日版和印刷图标，整批验证失败不写入卡库',()=>{
  for(const wrong of [{count:3},{jp:'【紫】'},{color:'绿'},{url:'https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no=A/OTHER'}]){
    const {db,items,b}=sample()
    b.energyComparison={jp:'【赤】',tc:'【紅紅】',count:1,color:'红',url:b.detail.url,...wrong}
    assert.throws(()=>installEvidence(db,items),/日版产能/)
    assert(db.all.every(c=>!evidenceFor(c)))
  }
})
test('导入表格改产能时保留相同正文，卡库单位和导入值分别说明',()=>{
  const {db,items,b}=sample()
  b.detail.generatedEnergy='【赤赤】'
  b.conflicts=[{field:'generatedEnergy',expected:1,actual:2,reason:'mismatch'}]
  installEvidence(db,items)
  const regular=db.byId.get(b.id)!
  assert.equal(regular.gen,2)
  assert.match(analyzeEffect(regular).supply!.note,/采用基础产能 2 点/)
  const report=compilePool(db,tableText('卡号,产能\nLAB-1-002,0'))
  const imported=install(db,report.groups[0]).cards[0]
  assert.equal(evidenceFor(imported)?.id,b.id)
  assert.equal(imported.gen,0)
  assert.match(analyzeEffect(imported).supply!.note,/导入表格指定基础产能 0 点/)
  assert.equal(regular.gen,2)
})
