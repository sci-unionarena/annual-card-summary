import {norm as semanticNorm,safeKeywords,semanticKeywords,splitTrigger} from './semantics.ts'
import {COLORS,TRIGGERS,clean,capacity,type Card,type Catalog,type Work,type Trigger,type Kind} from './cards.ts'
import type {Sheet} from './table.ts'
import {inheritEvidence} from './evidence.ts'
const headers={
  series:['作品','作品名称','作品名','系列','系列名','作品系列','卡池','IP','series','work','franchise','universe','タイトル','作品名简称','作品代号'],
  id:['卡号','卡牌编号','卡牌号码','卡片编号','卡片号码','卡片ID','卡牌ID','卡牌代码','卡编','编号','编号ID','卡片No','卡牌No','卡编号','卡片号','代码','ID','code','cardid','cardno','number','no','cardnumber','カード番号','カードNo'],
  name:['卡名','卡牌名称','卡片名称','卡牌名','卡片名','中文','名字','名称','中文名','中文卡名','卡牌中文名','name','cardname','title','カード名','角色名','简中卡名'],
  kind:['类型','卡牌类型','卡片类型','种类','卡种','卡类','类别','卡牌种类','type','kind','cardtype','カード種類','カードタイプ'],
  color:['颜色','卡色','色','卡牌颜色','卡片颜色','属性','能量颜色','color','colour','cardcolor','カラー'],
  cost:['费用','费','费数','费值','所需能量','需要能量','能量消耗','必要能量','要求能量','需能量','消耗能量','需要能源','能量费用','登场费用','必要能源','能量','卡牌费用','消耗','cost','ecost','energycost','energy','requiredenergy','必要エナジー','必要エネルギー'],
  ap:['消耗AP','AP','行动点','需要AP','AP需求','所需AP','AP消耗','AP费用','APcost','costAP','必要AP','行动力','actionpoints','消耗行动点','AP值'],
  bp:['BP','战力','力量','战斗力','攻击力','基础BP','BP值','power','basebp','battlepower'],
  gen:['产能','产费','能量产出','发生能源','发生能量','提供能量','產生能量','产生能量','能量产生','能量生成','供能','产出','供给能量','gen','generation','generatedenergy','energygeneration','energygenerated','発生エナジー'],
  traits:['特征','特性','阵营','属性特征','特征标签','标签','职业','卡牌特征','角色特征','特徵','trait','traits','feature','features','affinity','tags','class','特徴'],
  effect:['效果','效果文本','卡片效果','卡牌效果','效果说明','效果描述','描述','能力文本','能力效果','能力','技能','文本','卡片文本','卡面效果','文字效果','技能描述','effect','effects','texteffect','text','cardtext','effecttext','description','ability','abilities','ルールテキスト','効果','テキスト'],
  trigger:['触发','触发效果','触发器','触发类型','触发种类','触发图标','trigger','triggertype','トリガー','扳机','触发技能'],
  triggerText:['触发说明','触发文本','触发原文','触发描述','触发效果文本','triggertext','triggerdescription','triggerdetails'],
  stock:['持有数量','持有','数量','拥有数量','库存','可用数量','可用张数','张数','拥有张数','stock','qty','count','owned','quantity','copies'],
  limit:['同名上限','同号上限','最大数量','上限','投入上限','限卡','最大张数','可投入张数','limit','maxcopies','copylimit'],
  rarity:['稀有度','罕贵度','稀有度标识','rarity','レアリティ'],
  group:['体系','系统','主题','流派','卡组体系','组合','archetype','engine','group'],
  skills:['关键词','关键字','技能标签','效果标签','keywords','keyword','机制','机制标签'],
}
export type Field=keyof typeof headers
export const fields=Object.keys(headers) as Field[]
export const fieldName=(key:Field)=>headers[key][0]
const repl:Record<string,string>={'類':'类','編':'编','單':'单','顏':'颜','號':'号','種':'种','點':'点','屬':'属','費':'费','產':'产','徵':'征','觸':'触','發':'发','數':'数','稱':'称','張':'张','體':'体','組':'组','戰':'战','擊':'击','籤':'签','臺':'台','欄':'栏','顯':'显','場':'场','說':'说','關':'关','級':'级','簡':'简','陣':'阵','營':'营','擁':'拥','庫':'库','鍵':'键','標':'标','動':'动','統':'统','礎':'础','職':'职','業':'业','顧':'顾','貴':'贵','來':'来','傷':'伤','護':'护','術':'术','襲':'袭','強':'强','禦':'御','鄰':'邻','壓':'压','綠':'绿','紅':'红','藍':'蓝','黃':'黄'}
const norm=(s:string)=>s.normalize('NFKC').replace(/[\u3400-\u9fff]/g,c=>repl[c]||c)
const cell=(v:unknown)=>v===undefined||v===null?'':String(v).replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b\ufeff]/g,'').trim()
const tidy=(v:unknown)=>clean(norm(cell(v)).replace(/[\[(【].*?[\])】]|[?#*\\.]/g,''))
const labels=new Map(fields.flatMap(key=>headers[key].map(x=>[tidy(x),key] as const)))
export type Mapping=Partial<Record<Field,number>>
export function detect(sheet:Sheet){
  let columns:Mapping={},start=0,best=0
  sheet.rows.slice(0,35).forEach((row,i)=>{
    const result:Mapping={}
    row.forEach((v,j)=>{
      const key=labels.get(tidy(v))
      if(key&&result[key]===undefined)result[key]=j
    })
    const score=Object.keys(result).length+('name' in result?3:0)+('cost' in result?2:0)
    if(score>best){columns=result;start=i;best=score}
  })
  return {start,columns}
}
const colors:Record<string,Card['color']>={
  '红':'红','赤':'红',r:'红',red:'红','蓝':'蓝','青':'蓝',b:'蓝',blue:'蓝','绿':'绿','緑':'绿',g:'绿',green:'绿',
  '紫':'紫',p:'紫',purple:'紫',violet:'紫','黄':'黄',y:'黄',yellow:'黄','全':'全','无':'全','多':'全','任意':'全','无指定':'全',
  '通用':'全','混':'全','中立':'全','白':'全','彩':'全',all:'全',any:'全',neutral:'全',colorless:'全',
}
const kinds:Record<string,Kind>={
  '角色':'角色','人':'角色','人物':'角色','单位':'角色','角色类':'角色','キャラクター':'角色',character:'角色',ch:'角色',char:'角色',c:'角色',unit:'角色',
  '事件':'事件','活动':'事件','技能':'事件','行动':'事件',ev:'事件','イベント':'事件',event:'事件',e:'事件',spell:'事件',
  '场地':'场地','场域':'场地','地形':'场地','区域':'场地','フィールド':'场地','支援':'场地',field:'场地',fl:'场地',stage:'场地',f:'场地',
  ap:'AP','行动点':'AP','行动点数':'AP',actionpoint:'AP',apcard:'AP','アクションポイント':'AP',
}
function toTrigger(v:string):Trigger{
  const normalized=semanticNorm(v)
  const t=clean(normalized).toUpperCase()
  const tagged=/^(?:[【\[]\s*(?:触发|trigger)?\s*[:：]?\s*)?(?:draw|active|get|color|raid|special|final|颜色|特别|特殊|最终|抽卡|抽牌|获得|激活|活动|突袭)\s*(?:[\]】]|[:：]|$)/i.test(normalized.trim())
  if(!tagged&&/(?:敌方|对方|对手|双方|禁止|不能|不可|不得|无法|不会|opponent|enemy|cannot)/i.test(normalized)&&!/(?:特殊|特别|颜色|最终|SPECIAL|COLOR|FINAL)/i.test(normalized))return ''
  if(!v||/^(无|没有|NONE|NULL|0|无触发|N\/A)$/.test(t))return ''
  for(const k of TRIGGERS)if(t.includes(k))return k
  if(/颜色|カラ|色触发|^色$/.test(t))return 'COLOR'
  if(/特殊|特别|スペシャル|^SP$/.test(t))return 'SPECIAL'
  if(/最终|最后|ファイナル|終結/.test(t))return 'FINAL'
  if(/突袭|レイド/.test(t))return 'RAID'
  if(/抽卡|抽牌|抽1|ドロー/.test(t))return 'DRAW'
  if(/激活|活动|アクティブ|重置/.test(t))return 'ACTIVE'
  if(/^(?:获得|获取)$|ゲット|加入手牌/.test(t)||tagged&&/获得/.test(t))return 'GET'
  return ''
}
function tags(s:string){return Array.from(new Set(s.split(/\s*(?:\r?\n|[|/／、；,，;·+＆&]|】\s*【|〉\s*〈|》\s*《)\s*/).map(k=>k.replace(/^(?:特征[:：]?|【|《|〈|\[)|[】》〉\]]$/g,'').trim()).filter(k=>k&&!/^[-—无無/]$/.test(k))))}
export const keywordList=semanticKeywords
const isEmpty=(s:string)=>!s||/^[-—/－ー]$/.test(s)
function integer(v:string,def:number,field:Field,max:number){
  if(isEmpty(v))return def
  const raw=norm(v).replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'').replace(/(?:红|赤|蓝|青|绿|緑|黄|紫|无|全|能量|费用|费|色|点|张|BP|AP|[个×x])|\s/gi,'')
  if(!/^\+?\d+(?:\.0+)?\+?$/.test(raw)||parseFloat(raw)>max)throw Error(fieldName(field)+' 需要 0 至 '+max+' 的整数')
  return parseFloat(raw)
}
type Mini=Omit<Card,'match'|'prints'|'series'|'id'>&{sourceId:string;rarity:string}
export type Bundle={name:string;items:Mini[];token:string}
export type PoolReport={groups:Bundle[];total:number;problems:string[];warnings:string[];count:number;fields:Field[];duplicate:number}
export type Remap=ReturnType<typeof detect>
function shortId(source:string){
  let a=2166136261,b=0
  for(let i=0;i<source.length;i++){a=Math.imul(a^source.charCodeAt(i),16777619);b=Math.imul(b,31)+source.charCodeAt(i)|0}
  return 'Z'+(a>>>0).toString(36).toUpperCase()+(b>>>0).toString(36).toUpperCase()
}
export function poolId(name:string,items:Mini[]){return shortId(JSON.stringify([name,items]))}
const nil=(v:string)=>!v||/^(无|無|なし|none|null|na|0|[-—/－ー])$/i.test(v)
function officialCard(s:string,db:Catalog){
  if(!s)return
  const stripped=norm(s).toUpperCase().split('/').at(-1)!.replace(/(?:_P\d+|[★☆]+|_S)$/,'').replace('_AP','-AP')
  const c=db.byId.get(stripped)
  if(c&&!c.sourceId)return c
}
export function compilePool(db:Catalog,sheets:Sheet[],remaps?:Remap[],fallback=''):PoolReport{
  const report:PoolReport={groups:[],total:0,problems:[],warnings:[],count:0,fields:[],duplicate:0}
  const groups=new Map<string,Map<string,Mini>>()
  const fieldsSeen=new Set<Field>(),messages=new Set<string>()
  for(const [sheetNo,sheet] of sheets.entries()){
    const {start,columns}=remaps?.[sheetNo]??detect(sheet)
    const keys=Object.keys(columns) as Field[]
    const inSheet=sheets.length>1?sheet.name+' · ':''
    if(!('name' in columns||'id' in columns)||keys.length<2){
      const error=inSheet+'未找到表头。至少需要卡名和费用，或官网卡号和一列其他数据。'
      if(sheets.length>1)messages.add(error+' 已略过此页。')
      else report.problems.push(error)
      continue
    }
    if(new Set(Object.values(columns)).size!==keys.length){report.problems.push(inSheet+'不同字段不能使用同一列');continue}
    keys.forEach(k=>fieldsSeen.add(k))
    let serial=0
    sheet.rows.forEach((row,i)=>{
      if(i<=start||!row?.length)return
      const get=(f:Field)=>cell(row[columns[f]??-1])
      if(!keys.some(k=>get(k)))return
      const at=inSheet+'第 '+(i+1)+' 行'
      if(labels.get(tidy(get('name')))==='name'&&labels.get(tidy(get('cost')))==='cost')return
      try{
        const number=get('id')
        const official=officialCard(number,db)
        const name=get('name')||official?.name||''
        if(!name)throw Error('缺少卡名'+(number?'，卡号也未在官网索引中找到':''))
        if(name.length>130||number.length>90)throw Error('卡名或卡号过长，请检查列对应关系')
        const current=official&&db.titles.get(official.series)
        const series=get('series')||current?.name||fallback.trim()||sheet.name||'我的卡表'
        if(series.length>80)throw Error('作品名超过 80 字符')
        const rawKind=get('kind'),rawCost=get('cost')
        const kind=rawKind?kinds[clean(norm(rawKind)).replace(/卡牌?$|card$/,'')]:official?.kind||'角色'
        if(!kind)throw Error('无法识别类型「'+rawKind.slice(0,16)+'」')
        const rawColor=norm(get('color')||rawCost.match(/[红紅赤蓝藍青緑綠绿黄黃紫]/)?.[0]||'')
        const color=kind==='AP'?'':isEmpty(rawColor)?official?.color||'全':colors[clean(rawColor).replace('色','')]
        if(!color&&kind!=='AP')throw Error('无法识别颜色「'+rawColor.slice(0,16)+'」')
        if(!rawCost&&!official&&kind!=='AP')throw Error('缺少费用，请给零费卡填写 0')
        const cost=integer(rawCost,official?.cost??0,'cost',100)
        const ap=integer(get('ap'),official?.ap??(kind==='AP'?0:1),'ap',10)
        const bp=integer(get('bp'),official?.bp??0,'bp',1000000)
        const gen=integer(get('gen'),official?.gen??(kind==='角色'?1:0),'gen',20)
        const stock=isEmpty(get('stock'))?undefined:integer(get('stock'),4,'stock',999999)
        const maxCopies=isEmpty(get('limit'))?undefined:integer(get('limit'),4,'limit',50)
        const text=get('effect')
        if(text.length>6000)throw Error('效果文本超过 6,000 字符')
        const rawTrig=get('trigger')
        const triggerText=get('triggerText')||splitTrigger(text).trigger
        // A description can mention an action without identifying the icon.
        // A known card keeps its printed icon unless the type is overridden.
        const trigger=rawTrig?toTrigger(rawTrig):official?.trigger||toTrigger(triggerText)
        const extraTrigger=triggerText||(!nil(rawTrig)&&rawTrig!==trigger?rawTrig:undefined)
        if((extraTrigger?.length||0)>6000)throw Error('触发文本超过 6,000 字符')
        if(!trigger&&(!nil(rawTrig)||!nil(triggerText)))messages.add('有触发文本无法归类，已保留原文。请核对 COLOR、SPECIAL 和 FINAL 的限制。')
        const traits=get('traits')?tags(get('traits')):official?.traits||[]
        const skills=tags(get('skills'))
        const keywords=text?safeKeywords(text,skills):[...new Set([...safeKeywords(text,skills),...(official?.keywords??[])])]
        if(text&&skills.some(tag=>!keywords.includes(tag)))messages.add('部分关键词无正文支持，已保留效果原文并略过未经确认的标签。')
        if(traits.length>40||keywords.length>50||[...traits,...skills].some(x=>x.length>95))throw Error('特征或关键词过长，请检查分隔符和列对应关系')
        const sourceId=official?.id||number||('AUTO-'+(sheetNo+1)+'-'+String(++serial).padStart(4,'0'))
        const item:Mini={name,original:official?.original??name,kind,color,cost,ap,bp,gen,trigger,extraTrigger:extraTrigger||(!rawTrig?official?.extraTrigger:undefined),traits,keywords,
          sourceId,official:official?.id,effect:text||official?.effect,reviewed:!text&&official?.reviewed||undefined,stock,maxCopies,group:get('group').slice(0,70)||undefined,
          rarity:get('rarity').slice(0,12)||official?.prints[0].rarity||'EDIT'}
        if(!groups.has(series))groups.set(series,new Map())
        const map=groups.get(series)!
        const key=sourceId.toLocaleUpperCase()
        if(map.has(key)){
          const before=map.get(key)!
          const stable=(c:Mini)=>JSON.stringify({...c,stock:undefined,rarity:undefined,sourceId:undefined})
          if(stable(before)!==stable(item))throw Error('同号卡 '+sourceId+' 的内容不一致，请核对')
          if(before.stock!==undefined&&item.stock!==undefined)before.stock=Math.min(999999,before.stock+item.stock)
          else before.stock=undefined
          report.duplicate++
          return
        }
        if(!number)messages.add('缺少卡号的行已自动编号，同名的不同编号会独立计数。')
        if(!official&&kind!=='AP'){
          if(!rawColor)messages.add('未标明颜色的牌按通用处理。')
          if(!get('bp')&&kind==='角色')messages.add('缺少 BP 时保留空值，练习场将按费用估算。')
          if(!rawKind)messages.add('未标明类型的牌按角色处理。')
          if(!get('gen'))messages.add('未标明产能时，角色按 1 点、其他按 0 点估算。')
        }
        map.set(key,item)
        report.total++
      }catch(e){report.count++;if(report.problems.length<18)report.problems.push(at+' · '+(e as Error).message)}
    })
  }
  if(!report.total&&!report.problems.length)report.problems.push('未读到有效卡牌，请检查表头和数据行')
  if(groups.size>120)report.problems.push('识别出超过 120 个作品，请检查「作品」列或分批导入')
  for(const [name,map] of groups){
    const items=[...map.values()].sort((a,b)=>a.sourceId<b.sourceId?-1:a.sourceId>b.sourceId?1:0)
    report.groups.push({name,items,token:poolId(name,items)})
  }
  if(report.duplicate)messages.add('已合并 '+report.duplicate+' 行相同编号，持有数量相加，同号上限保持不变。')
  report.fields=[...fieldsSeen];report.warnings=[...messages]
  return report
}
export function makeWork(db:Catalog,bundle:Bundle):Work{
  const {name,items,token}=bundle
  const all=items.map((item,n)=>{
    const {rarity,...c}=item
    const id=token+'~'+n,series=token
    const known=c.official?db.byId.get(c.official):null
    const installed={...c,id,series,cues:!c.effect?known?.cues:undefined,prints:known?.prints??[{code:id,rarity,tc:false}],
      match:[c.sourceId,c.name,c.original,c.color,c.kind,c.trigger,c.extraTrigger||'',c.effect||'',c.group||'',...c.traits,...c.keywords].map(clean).join(' ')}
    inheritEvidence(installed,known)
    return installed
  })
  const cards=all.filter(c=>c.kind!=='AP'),apCards=all.filter(c=>c.kind==='AP')
  return {id:token,name,en:'IMPORTED SERIES',custom:true,available:capacity(cards)>=50,match:clean(name+token+'自定义导入'),
    cards,apCards,fast:cards.slice().sort((a,b)=>b.keywords.length-a.keywords.length||a.cost-b.cost),
    colors:COLORS.filter(x=>cards.some(c=>c.color===x)),sets:[]}
}
export function install(db:Catalog,bundle:Bundle){
  const work=db.titles.get(bundle.token)
  if(work)return work
  const w=makeWork(db,bundle)
  db.works.unshift(w);db.titles.set(w.id,w)
  for(const card of w.cards.concat(w.apCards)){db.byId.set(card.id,card);db.all.push(card)}
  return w
}
