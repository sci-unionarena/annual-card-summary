import hints from '../public/data/cues.json' with {type:'json'}
const cueTable=hints as {labels:string[];byCard:Record<string,number[]>}
import partA from '../public/data/notes1a.json' with {type:'json'}
import partB from '../public/data/notes1b.json' with {type:'json'}
import partC from '../public/data/notes2.json' with {type:'json'}
const interpretations=Object.assign({},partA,partB,partC) as Record<string,string[]>
export const COLORS = ['红','蓝','绿','黄','紫'] as const
export type Color = typeof COLORS[number]
export const HUES = { 红:'#f2606e', 蓝:'#538fff', 黄:'#f4bc45', 绿:'#36cc92', 紫:'#ad75fb', 全:'#d0bddf', '':'#8d92a9' }
export const KINDS = ['角色','场地','事件','AP'] as const
export type Kind = (typeof KINDS)[number]
export const TRIGGERS = ['COLOR','SPECIAL','FINAL','RAID','GET','DRAW','ACTIVE'] as const
export const LIMITED = ['SPECIAL','COLOR','FINAL'] as const
export type Trigger = typeof TRIGGERS[number] | ''
export type Limited = typeof LIMITED[number]
export const TRIGGER_NAMES = { GET:'获得', COLOR:'颜色', DRAW:'抽卡', ACTIVE:'激活', RAID:'突袭', FINAL:'最终', SPECIAL:'特殊', '':'无触发' }
export const CAPTIONS = {
  '':'没有触发效果',
  GET:'将这张卡加入手牌。',
  DRAW:'抽 1 张卡。',
  ACTIVE:'通常可让 1 张己方角色恢复活动，并在本回合提升其 BP。具体数值以卡面为准。',
  RAID:'可以将此卡加入手牌，或在满足条件时进行突袭。',
  COLOR:'按该卡的颜色触发效果处理，全套卡组的 COLOR 合计最多 4 张。',
  SPECIAL:'按卡面特殊触发效果处理，全套卡组的 SPECIAL 合计最多 4 张。',
  FINAL:'通常在生命区为空时，将牌库顶的 1 张卡放入生命区。FINAL 合计最多 4 张。',
}
export const SOURCE = 'https://www.unionarena-tcg.com'
export const EDITION = '2026-12-26'
export const RESTRICTIONS: Record<string,number> = {
  'IMS-3-040':1, 'MST-1-051':1, 'EVA-1-105':2, 'CGH-1-083':1,
  'CGD-1-070':1, 'EVA-1-004':1, 'EVA-1-051':1, 'EVA-1-063':1, 'EVA-1-041':2,
}
export const PRINTED_LIMITS: Record<string,number> = {
  'HTR-2-011':14,'JJK-3-072':3,'KMR-2-013':10,'HTR-1-026':3,
  'HTR-1-029':3,'GMR-1-023':12,'CGD-1-041':12,'SLG-1-030':12,
}
export interface Print { code: string; rarity:string; tc:boolean }
export type Card = {
  id:string; name:string; original:string; kind:Kind; color:Color|'全'|''
  cost:number; ap:number; bp:number; gen:number; trigger:Trigger; traits:string[]
  keywords:string[]; prints:Print[]; series:string; match:string
  sourceId?:string; official?:string; effect?:string; stock?:number; maxCopies?:number
  extraTrigger?:string; group?:string; reviewed?:boolean; cues?:string[]
}
export type Work = {
  id:string; name:string; en:string; match:string; cards:Card[]; apCards:Card[]
  fast:Card[]; colors:Color[]; sets:string[]; available:boolean; custom?:boolean
}
export type Catalog = { all:Card[]; byId:Map<string,Card>; works:Work[]; titles:Map<string,Work> }
export type Deck = {
  series:string; name:string; cards:Record<string,number>; art:Record<string,string>
  format:'asia'|'basic'; savedId?:string; sample?:boolean
}
export type SavedDeck = Deck & {savedId:string; date:number}
export type Entry = { card:Card; qty:number }
export const MAIN=50
export const ACTIONS=3
export type Stats = {
  total:number; ap:number; entries:Entry[]; kinds:Record<Kind,number>; triggered:number
  colors:Record<string,number>; powers:number[]; triggers:Record<Trigger,number>
  energy:number; bp:number; producers:number; raid:number; traits:Record<string,number>
}
export function clean(text:string){
  return text.normalize('NFKC').toLowerCase().replace(/[\s·・\-‐—_,/：:()（）《》「」!！"'★×]/g,'')
}
export const PINNED:Record<string,string[]> = {
  ARK:['1-042','1-072','1-048','1-027','1-076','1-012','2-051','1-087','1-059','1-015','1-060','2-017','2-038','1-092','2-044','2-023','2-066','2-004','1-102','2-042'],
  JJK:['1-012','1-040','1-022','1-008','1-048','1-054','1-005','1-050','1-069','1-081','1-084','1-093'],
  KMY:['1-008','1-011','1-090','1-071','1-079','1-020','1-024','1-035','1-052','1-087'],
  AOT:['1-092','1-089','1-010','1-077','1-094','1-002','1-061','1-048','1-053','2-022'],
  EVA:['1-005','1-013','1-033','1-039','1-018','1-034','1-043','1-079','1-080','1-082'],
  BLC:['1-041','1-053','1-050','1-085','1-081','1-024','1-047','1-014','1-093'],
  HTR:['1-007','1-019','1-074','1-043','1-037','1-092','1-012','1-056','1-078'],
  SAO:['1-041','1-037','1-013','1-091','1-081','1-060','1-018','1-071','1-022'],
  CGH:['1-017','1-007','1-036','1-004','1-092','1-060','1-084','1-081'],
}
const rorder=['SR','PcSR','UR','SP','R','PcR','U','C','PcC','PR','OBC','AP']
export function rarityRank(c:Card){ const rank=rorder.indexOf(c.prints[0].rarity);return rank===-1?100:rank }
export function titleRank(c:Card) {
  const p=PINNED[c.series]?.indexOf(c.id.slice(4)) ?? -1
  return p>=0 ? p : 30+rarityRank(c)*2 + Number(c.prints.length<2)
}
type RecordRow = [string,string,string,Kind,Card['color'],number,number,number,number,Trigger,string[],string[],[string,string,number][],string]
export function makeCatalog(raw:unknown,titles:unknown): Catalog {
  const works:Work[]=(titles as string[][]).map(([id,name,en,other])=>({
    id,name,en,match:clean([id,name,en,other].join(' ')),cards:[],apCards:[],fast:[],colors:[],sets:[],available:false,
  }))
  const table=new Map(works.map(w=>[w.id,w]))
  const byId=new Map<string,Card>()
  const all:Card[]=[]
  for(const [id,name,original,kind,color,cost,ap,bp,gen,trigger,traits,keywords,versions,alias] of raw as RecordRow[]){
    const series=id.slice(0,3)
    const work=table.get(series)!
    const prints=versions.map(([code,rarity,tc])=>({code,rarity,tc:!!tc}))
    const note=interpretations[id]
    const cues=(cueTable.byCard[id]||[]).map(i=>cueTable.labels[i])
    const term=[id,...cues,note?.[0]||'',note?.[1]||'',name,original,alias,kind,kind==='场地'?'场域':'',color,trigger,TRIGGER_NAMES[trigger],...traits,...keywords,...prints.map(v=>v.code)].map(clean).join(' ')
    const card={id,name,original,kind,color,cost,ap,bp,gen,trigger,traits,keywords,prints,series,match:term,cues,effect:note?.[0],extraTrigger:note?.[1],reviewed:!!note}
    byId.set(id,card)
    all.push(card)
    ;(kind==='AP'?work.apCards:work.cards).push(card)
  }
  for(const w of works){
    w.colors=COLORS.filter(color=>w.cards.some(c=>c.color===color))
    w.sets=[...new Set([...w.cards,...w.apCards].flatMap(c=>c.prints.map(x=>x.code.split('/')[0])))].sort()
    w.available=w.cards.reduce((n,c)=>n+limitOf(c,'asia'),0)>=MAIN
    w.fast=[...w.cards].sort((a,b)=>titleRank(a)-titleRank(b)||a.id.localeCompare(b.id))
  }
  return {all,byId,works,titles:table}
}
export function limitOf(card:Card, format:Deck['format']):number{
  const key=card.official||card.id
  const bound=card.kind==='AP'?ACTIONS:PRINTED_LIMITS[key]??4
  return Math.min(card.stock??MAIN,card.maxCopies??bound,card.official?bound:MAIN,
    format==='asia'?(RESTRICTIONS[key]??MAIN):MAIN)
}
export const displayId=(c:Card)=>c.sourceId||c.id
export function capacity(cards:Card[],format:Deck['format']='asia'){
  const free={SPECIAL:4,COLOR:4,FINAL:4}
  return cards.reduce((sum,c)=>{
    if(c.kind==='AP')return sum
    let n=limitOf(c,format)
    if(limited(c.trigger)){n=Math.min(n,free[c.trigger]);free[c.trigger]-=n}
    return sum+n
  },0)
}
export function artOf(card:Card, selection?:string):Print{
  const current=selection && card.prints.find(p=>p.code===selection)
  if(current)return current
  // The featured view shows the illustrated alternative when one exists.
  return (rarityRank(card)<6 && card.prints.find(p=>p.code.endsWith('_p1') && p.code.split('/')[0]===card.prints[0].code.split('/')[0])) || card.prints[0]
}
export function siteLink(p:Print,lang?:'tc'|'jp'){
  return SOURCE+'/'+(lang??(p.tc?'tc':'jp'))+'/cardlist/detail.php?card_no='+encodeURIComponent(p.code)
}
export function fileName(p:Print){ return p.code.replace('/','_').replace('★','_s')+'.png' }
export function imageLink(p:Print,region?:'tc'|'jp'){
  const lang=region || (p.tc?'tc':'jp')
  return SOURCE+'/'+lang+'/images/cardlist/card/'+fileName(p)+(lang==='tc'?'?v5':'?v9')
}
export function emptyDeck(w:Work, name='未命名卡组', format:Deck['format']='asia'):Deck{
  return {series:w.id,name,cards:{},art:{},format}
}
export function initialDeck(catalog:Catalog):Deck {
  const deck=emptyDeck(catalog.titles.get('ARK')!,'罗德岛小队')
  return {...deck,sample:true,cards:{
    'ARK-1-042':3,'ARK-1-048':2,'ARK-1-059':3,'ARK-1-060':2,'ARK-1-045':3,
    'ARK-1-039':4,'ARK-1-049':2,'ARK-1-061':2,'ARK-1-064':3,
  }}
}
export function tally(db:Catalog,deck:Deck):Stats{
  const r:Stats={
    total:0,ap:0,entries:[],kinds:{角色:0,事件:0,场地:0,AP:0},triggered:0,
    colors:{红:0,蓝:0,绿:0,黄:0,紫:0,全:0}, powers:Array(8).fill(0),
    triggers:{SPECIAL:0,COLOR:0,FINAL:0,DRAW:0,ACTIVE:0,GET:0,RAID:0,'':0},
    energy:0,bp:0,producers:0,raid:0,traits:Object.create(null),
  }
  for(const [id,qty] of Object.entries(deck.cards)){
    const c=db.byId.get(id)
    if(!c || !(qty>0)) continue
    r.entries.push({card:c,qty})
    r.kinds[c.kind]+=qty
    if(c.kind==='AP'){r.ap+=qty;continue}
    r.total+=qty
    r.triggers[c.trigger]+=qty
    if(c.trigger)r.triggered+=qty
    r.powers[Math.min(7,c.cost)]+=qty
    r.colors[c.color]+=qty
    r.energy+=qty*c.cost
    r.bp+=qty*c.bp
    if(c.cost===0 && c.ap===1 && c.gen>0 && c.kind!=='事件')r.producers+=qty
    if(c.keywords.includes('突袭'))r.raid+=qty
    for(const t of c.traits)r.traits[t]=(r.traits[t] || 0)+qty
  }
  return r
}
export const limited=(t:Trigger):t is Limited=>(LIMITED as readonly string[]).includes(t)
export function blockReason(deck:Deck,stats:Stats,c:Card):string{
  if(c.series!==deck.series && c.kind!=='AP')return '不同作品的卡牌不能混入同一主卡组'
  const max=limitOf(c,deck.format)
  if(!max)return '这张卡的可用数量为 0'
  if((deck.cards[c.id]??0)>=max)return '同卡号最多放入 '+max+' 张'+(max<4 && RESTRICTIONS[c.official||c.id]?'（亚洲限卡表）':'')
  if(c.kind==='AP')return stats.ap>=ACTIONS?'已选满 3 张行动点卡':''
  if(limited(c.trigger) && stats.triggers[c.trigger]>=4)return c.trigger+' 触发卡合计最多 4 张'
  if(stats.total>=MAIN)return '主卡组已满 50 张，请先移除一张'
  return ''
}
export function validate(db:Catalog,deck:Deck,complete=false):string[]{
  const problems:string[]=[]
  if(!db.titles.has(deck.series))problems.push('作品代码无效')
  if(!['asia','basic'].includes(deck.format))problems.push('构筑规则无效')
  for(const [id,qty] of Object.entries(deck.cards)){
    const c=db.byId.get(id)
    if(!c){problems.push('未收录卡号 '+id);continue}
    if(c.series!==deck.series && c.kind!=='AP')problems.push(id+' 与当前作品不符')
    if(!Number.isInteger(qty)||qty<1)problems.push(id+' 数量无效')
    else if(qty>limitOf(c,deck.format))problems.push(id+' 同号上限 '+limitOf(c,deck.format)+' 张')
    if(deck.art[id] && !c.prints.some(v=>v.code===deck.art[id]))problems.push(id+' 版本无效')
  }
  const stats=tally(db,deck)
  if(stats.total>MAIN)problems.push('主卡组超过 50 张')
  if(complete&&stats.total<MAIN)problems.push('主卡组还差 '+(MAIN-stats.total)+' 张')
  if(stats.ap>ACTIONS)problems.push('最多另选 3 张行动点卡')
  for(const t of LIMITED)if(stats.triggers[t]>4)problems.push(t+' 触发卡合计最多 4 张')
  return problems
}
export function change(deck:Deck,card:Card,step:number,version?:Print):Deck{
  const cards={...deck.cards},art={...deck.art}
  const qty=(cards[card.id]??0)+step
  if(qty<=0){delete cards[card.id];delete art[card.id]}
  else {
    cards[card.id]=qty
    art[card.id]=(version || artOf(card,art[card.id])).code
  }
  return {...deck,cards,art,sample:false}
}
export function dominant(stats:Stats):Color | undefined{
  return COLORS.filter(c=>stats.colors[c]>0).sort((a,b)=>stats.colors[b]-stats.colors[a])[0]
}
export const namesByKind:Record<Kind,string>={角色:'角色',场地:'场地',事件:'事件',AP:'行动点'}
