import test from 'node:test'
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {makeCatalog,capacity,tally,limitOf,emptyDeck,validate,initialDeck,artOf,type Deck} from '../src/cards.ts'
import {analyze,plansFor} from '../src/engines.ts'
import {jsonList,textList,deckCode,readDeck,parseList} from '../src/io.ts'
import {compilePool,detect,install,makeWork} from '../src/pools.ts'
import {sampleRows} from '../src/sample.ts'
import {decodeText,delimited,tableText,readTable,FILE_LIMIT} from '../src/table.ts'

const read=(name:string)=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url),'utf8'))
const db=makeCatalog(read('cards'),read('works'))
const tables=(rows:unknown[][],name='输入')=>[{name,rows}]
const compile=(source:string)=>compilePool(db,tableText(source))
const sample=compilePool(db,tables(sampleRows()))
const example=install(db,sample.groups[0])
const roundTrip=(d:Deck)=>{
  const code=deckCode(d)
  for(const raw of [textList(db,d),jsonList(d),code,'https://example.invalid/tool#deck='+code+'&a=1']){
    const r=parseList(db,raw)
    assert.deepEqual(r.errors,[])
    assert.ok(r.deck)
    assert.equal(r.deck.name,d.name)
    assert.equal(r.deck.series,d.series)
    assert.equal(r.deck.format,d.format)
    assert.deepEqual(r.deck.cards,d.cards)
  }
}

test('表格文本支持 BOM、引号内换行、逗号及成对的双引号',()=>{
  const [sheet]=tableText('\uFEFF卡名,费用,效果,BP\r\n"信使,甲",1,"登场抽 1 张，\n然后展示""证物""","2,500"\r\n')
  assert.deepEqual(sheet.rows[1],['信使,甲','1','登场抽 1 张，\n然后展示"证物"','2,500'])
  const r=compilePool(db,[sheet])
  assert.deepEqual(r.problems,[])
  assert.equal(r.groups[0].items[0].bp,2500)
  assert.ok(r.groups[0].items[0].keywords.includes('抽卡'))
  assert.throws(()=>delimited('a,b\n"末尾缺引号',','),/双引号/)
  assert.throws(()=>tableText('  \r\n '),/粘贴/)
  assert.throws(()=>tableText('{bad}'),/JSON/)
})
test('识别剪贴板、分号表格、UTF-16、GB18030 与小型纯文本文件',async()=>{
  for(const delim of ['\t',';','，']){
    const rows=tableText('卡名'+delim+'费用\nA'+delim+'0')[0].rows
    assert.deepEqual(rows,[['卡名','费用'],['A','0']])
  }
  assert.equal(decodeText(Uint8Array.from([0xff,0xfe,0x61,0,0x62,0])),'ab')
  assert.equal(decodeText(Uint8Array.from([0xfe,0xff,0,0x61,0,0x62])),'ab')
  assert.equal(decodeText(Uint8Array.from([0xd6,0xd0,0xce,0xc4])),'中文')
  const sheets=await readTable(new File(['卡名\t费用\n信使\t0'],'阵营.tsv'))
  assert.equal(sheets[0].name,'阵营')
  assert.equal(compilePool(db,sheets).total,1)
  await assert.rejects(readTable(new File(['test'],'wrong.xls')),/Excel/)
  await assert.rejects(readTable({size:FILE_LIMIT+1} as File),/16 MB/)
})
test('Excel 稀疏列、说明行和手动映射均保持正确的列索引',()=>{
  const rows:unknown[][]=[]
  rows[1]=['全卡表']
  rows[5]=[,'卡名',,'费用','持有数量','效果文本']
  rows[6]=[,'巡查员',,0,3,'驻守']
  const [sheet]=tables(rows)
  assert.deepEqual(detect(sheet),{start:5,columns:{name:1,cost:3,stock:4,effect:5}})
  const raw=tables([['a','b','c'],['队长','1','巡查队']])
  assert.ok(compilePool(db,raw).problems.length)
  const r=compilePool(db,raw,[{start:0,columns:{name:0,cost:1,group:2}}],'首都')
  assert.equal(r.groups[0].name,'首都')
  assert.equal(r.groups[0].items[0].group,'巡查队')
  assert.match(compilePool(db,raw,[{start:0,columns:{name:0,cost:0}}]).problems[0],/同一列/)
})
test('JSON 支持卡牌数组、嵌套对象、二维数组，保留多特征与效果字段',()=>{
  const item={series:'镜湖',id:'Z-03',name:'破冰人',color:'blue',cost:0,ap:1,bp:1000,traits:['海','风'],effect:'抽取 1 张牌并恢复 1 点能量',stock:2}
  for(const data of [[item],{cards:[item]},[Object.keys(item),Object.values(item)]]){
    const r=compile(JSON.stringify(data))
    assert.deepEqual(r.problems,[])
    const c=r.groups[0].items[0]
    assert.equal(c.color,'蓝')
    assert.deepEqual(c.traits,['海','风'])
    assert.ok(c.keywords.includes('抽卡')&&c.keywords.includes('充能'))
    assert.equal(c.stock,2)
  }
})
test('中文繁体、英文和日文表头，按作品分池并略过说明页',()=>{
  const sheets=[
    {name:'说明',rows:[['这里没有数据']]},
    {name:'甲',rows:[['作品','卡號','卡名','顏色','費用','特徵','觸發'],['A','X1','药师','藍色',1,'医师 / 野外','COLOR']]},
    {name:'乙',rows:[['series','cardNo','cardName','type','energyCost','trigger'],['B','X1','医师','event',2,'FINAL']]},
    {name:'丙',rows:[['作品','カード名','必要エナジー','トリガー'],['B','剑士',3,'ドロー']]},
  ]
  const r=compilePool(db,sheets)
  assert.deepEqual(r.problems,[])
  assert.equal(r.total,3)
  assert.equal(r.groups.length,2)
  assert.equal(r.groups[0].items[0].color,'蓝')
  assert.deepEqual(r.groups[0].items[0].traits,['医师','野外'])
  assert.deepEqual(r.groups[1].items.map(c=>c.trigger).sort(),['DRAW','FINAL'])
  assert.ok(r.warnings.some(m=>m.includes('说明')))
})
test('同卡号合并持有量，错误行保留原始位置，0 库存不能进组',()=>{
  const r=compile('作品,卡号,卡名,费用,持有数量\nA,01,一,0,2\nA,01,一,0,1\nA,02,二,1,0\nA,03,三,2,9\nA,01,冲突,0,2\nA,04,四,-3,1\nA,05,五,,4')
  assert.equal(r.total,3)
  assert.equal(r.duplicate,1)
  assert.equal(r.count,3)
  assert.match(r.problems[0],/第 6 行.*不一致/)
  assert.match(r.problems[1],/第 7 行.*费用/)
  assert.match(r.problems[2],/第 8 行.*费用/)
  const w=makeWork(db,r.groups[0])
  assert.equal(capacity(w.cards),7)
  assert.deepEqual(w.cards.map(c=>limitOf(c,'asia')),[3,0,4])
})
test('已知官网卡号补齐字段，库存不覆盖亚洲限卡上限',()=>{
  const r=compile('卡号,持有数量\nUA30BT/ARK-1-042_p1,2\nMST-1-051,8')
  assert.deepEqual(r.problems,[])
  assert.equal(r.groups.length,2)
  const [a,b]=r.groups.map(g=>makeWork(db,g).cards[0])
  assert.equal(a.official,'ARK-1-042')
  assert.equal(a.name,db.byId.get('ARK-1-042')!.name)
  assert.equal(a.bp,db.byId.get('ARK-1-042')!.bp)
  assert.equal(limitOf(a,'asia'),2)
  assert.equal(limitOf(b,'asia'),1)
  assert.equal(limitOf(b,'basic'),4)
})
test('固定卡号重排行后重用同一卡池，变更文本后建立新版本',()=>{
  const [headers,...cards]=sampleRows()
  const r=compilePool(db,tables([headers,...cards.reverse()]))
  assert.equal(r.groups[0].token,sample.groups[0].token)
  const before=db.works.length
  assert.equal(install(db,r.groups[0]),example)
  assert.equal(db.works.length,before)
  cards[0][10]='登场时抽 1 张'
  const changed=compilePool(db,tables([headers,...cards]))
  assert.notEqual(changed.groups[0].token,sample.groups[0].token)
})
test('示例卡池识别三支队伍、显式点名、主题密度和合法 50 张构筑',()=>{
  assert.deepEqual(sample.problems,[])
  assert.equal(sample.total,54)
  const plans=plansFor(db,example)
  assert.deepEqual(new Set(plans.slice(0,3).map(p=>p.label)),new Set(['潮汐队','赤轨队','暮光队']))
  assert.ok(plans.some(p=>p.pairs.some(pair=>pair.from.name==='深蓝引擎'&&pair.to.name==='潮汐测绘师')))
  for(const p of plans){
    assert.ok(p.deck&&p.stats)
    assert.deepEqual(validate(db,p.deck,true),[])
    assert.equal(p.stats.total,50)
    assert.ok(p.density>0)
    assert.ok((p.starter??0)>0)
    assert.ok(p.stats.entries.every(({card,qty})=>qty<=limitOf(card,'asia')&&card.series===example.id))
    roundTrip(p.deck)
  }
  assert.equal(plans,plansFor(db,example))
  const low=plansFor(db,example,'asia','低费')
  assert.ok(low.every(p=>p.profile==='低费'))
})
test('卡量不足时不伪造满组，单色不足时只在同作品内补齐',()=>{
  const header=['作品','卡号','卡名','费用','颜色','持有数量','特征','触发']
  const rows=Array.from({length:14},(_,i)=>['群岛','I'+i,'探险者'+i,i%5,i<7?'红':'蓝',4,'探险者',i<2?'SPECIAL':''])
  const pool=(n:number)=>install(db,compilePool(db,tables([header,...rows.slice(0,n)])).groups[0])
  const small=pool(13)
  assert.equal(capacity(small.cards),48)
  assert.ok(analyze(db,small).every(p=>!p.deck&&p.capacity===48))
  const full=pool(14)
  assert.equal(capacity(full.cards),52)
  for(const p of analyze(db,full)){
    assert.ok(p.mixed&&p.deck&&p.stats)
    assert.ok(p.stats.colors.红>0&&p.stats.colors.蓝>0)
    assert.ok(p.stats.triggers.SPECIAL<=4)
    assert.deepEqual(validate(db,p.deck,true),[])
  }
})
test('自定义体系、AP 卡与单套导出回读',()=>{
  const r=compile('卡名,卡号,费用,类型,体系,同号上限\n领航者,CAPTAIN,0,角色,航线,50\n行动,AP01,,AP,,')
  assert.deepEqual(r.problems,[])
  const w=install(db,r.groups[0])
  assert.equal(w.apCards.length,1)
  assert.equal(capacity(w.cards),50)
  const [p]=analyze(db,w)
  assert.ok(p.deck&&p.stats)
  assert.equal(p.category,'指定体系')
  assert.equal(p.label,'航线')
  assert.equal(p.stats.ap,0)
  const d={...p.deck,cards:{...p.deck.cards,[w.apCards[0].id]:3}}
  assert.equal(tally(db,d).ap,3)
  roundTrip(d)
})
test('官方牌表、异画、中文名称、数量后缀与 URL 均可读取',()=>{
  const deck=initialDeck(db)
  const art=artOf(db.byId.get('ARK-1-042')!)
  deck.art['ARK-1-042']=art.code
  deck.name='星轨 · 实验 🚀'
  roundTrip(deck)
  assert.equal(parseList(db,deckCode(deck)).deck?.art['ARK-1-042'],art.code)
  assert.deepEqual(parseList(db,'# 临时\nark-1-042 x2\n1× ARK-1-042').deck?.cards,{'ARK-1-042':3})
})
test('卡组读取拒绝混入其他作品、无效张数、越界版本与损坏的组牌码',()=>{
  const w=db.titles.get('ARK')!
  const base=emptyDeck(w)
  for(const raw of ['4 ARK-1-042\nJJK-1-001','5 ARK-1-042','1 ARK-1-042 x3','0 ARK-1-042','UA1.INVALID','{bad','x'.repeat(100001)]){
    const r=parseList(db,raw)
    assert.equal(r.deck,null)
    assert.ok(r.errors.length>0)
  }
  for(const info of [{...base,cards:{'ARK-1-042':1.5}},{...base,cards:{'ARK-1-042':1},art:{'ARK-1-042':'???'}},{...base,version:102},{...base,cards:{'???':1}}]){
    assert.equal(readDeck(db,info).deck,null)
  }
})
