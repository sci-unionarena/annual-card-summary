import {COLORS,KINDS,TRIGGERS,EDITION,MAIN,initialDeck,limitOf,type Catalog,type Deck,type SavedDeck} from './cards.ts'
import {install,poolId} from './pools.ts'
import {editRows,listRows,userPools,type PoolRow} from './vault.ts'
import {readDeck,title} from './io.ts'
import {RULE,ROUNDS,STYLES,ROLES,begin,apply,legal,scores,sameAction,type Force,type RecordGame} from './battle.ts'
import {verifyTrace} from './decisionReview.ts'
import {validFx} from './battleFx.ts'
import {snapshotVersion} from './arenaReport.ts'
import type {Lesson} from './coach.ts'

type WorkspaceData={
  drafts:Record<string,Deck>;active:string;saved:SavedDeck[];favorites:string[];layout:'grid'|'list'
}
type Pending={id:'arena';game:RecordGame;guide:boolean}
type Rows={pools:PoolRow[];matches:RecordGame[];lessons:Lesson[];scratch:Pending[]}
export type Archive=Rows&{format:'ua-deck-studio';version:1;edition:string;created:number;workspace:WorkspaceData}
export const ARCHIVE_LIMIT=64*1024*1024

// No browser-specific handles in the transfer file. Per-game token tables
// preserve the ability to replay even after their original pool is removed.
export async function snapshot(workspace:WorkspaceData):Promise<Archive>{
  const [pools,matches,lessons,scratch]=await Promise.all([
    listRows<PoolRow>('pools'),listRows<RecordGame>('matches'),listRows<Lesson>('lessons'),listRows<Pending>('scratch')
  ])
  const known=new Set(pools.map(p=>p.id))
  for(const item of userPools.values())if(!known.has(item.id))pools.push(item)
  return {format:'ua-deck-studio',version:1,edition:EDITION,created:Date.now(),workspace,pools,matches,lessons,
    scratch:scratch.filter(r=>r.id==='arena'&&!matches.some(m=>m.id===r.game.id))}
}
function requireValid(ok:unknown,message='备份中有无效字段'):asserts ok{
  if(!ok)throw Error(message)
}
const isText=(x:unknown,max:number,min=0)=>typeof x==='string'&&x.length>=min&&x.length<=max
const number=(x:unknown,high:number,low=0)=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=low&&x<=high
const isTime=(x:unknown)=>number(x,8640000000000000)
const id=(x:unknown):x is string=>typeof x==='string'&&/^[a-z0-9][a-z0-9._-]{0,119}$/i.test(x)
const absent=(x:unknown)=>x===undefined
const bool=(x:unknown)=>typeof x==='boolean'
const list=(x:unknown,max:number,min=0)=>Array.isArray(x)&&x.length>=min&&x.length<=max
const object=(v:unknown)=>!!v&&typeof v==='object'&&!Array.isArray(v)
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b)
const workToken=(v:string)=>/^Z[A-Z0-9]{2,14}$/.test(v)
const detachedCard=(v:string,origin?:string)=>/^Z[A-Z0-9]{2,14}~\d{1,5}$/.test(v)&&(!origin||v.startsWith(origin+'~'))

function keys(value:unknown,permitted:string){
  requireValid(object(value))
  const allowed=permitted.split(' ')
  for(const name of Object.keys(value as object))requireValid(allowed.includes(name),'存在版本不支持的字段')
}
function stamp(row:{date:number;id:string}){
  requireValid(id(row.id)&&isTime(row.date),'记录标识或日期不正确')
}
function unique(values:string[]){
  requireValid(new Set(values).size===values.length,'备份含重复的编号')
}
function validatePool(db:Catalog,row:PoolRow){
  keys(row,'id date bundle')
  stamp(row)
  keys(row.bundle,'token name items')
  const {items,token,name}=row.bundle
  requireValid(row.id===token&&workToken(token)&&isText(name,80,1)&&list(items,30000,1),'卡池标题、编号或大小异常')
  requireValid(!db.titles.has(token),'卡池编号重复或与作品索引冲突')
  const known=new Set<string>()
  for(const c of items){
    keys(c,'name original kind color cost ap bp gen trigger extraTrigger traits keywords sourceId official effect reviewed stock maxCopies group rarity')
    requireValid(isText(c.name,130,1)&&isText(c.original,160)&&isText(c.sourceId,90,1)&&isText(c.rarity,12,1),'卡名或卡号不正确')
    const ref=c.sourceId.toLocaleUpperCase()
    requireValid(!known.has(ref),'卡池中有重复的卡号')
    known.add(ref)
    requireValid(KINDS.includes(c.kind)&&(c.kind==='AP'?c.color==='':[...COLORS,'全'].includes(c.color))&&['',...TRIGGERS].includes(c.trigger),'卡牌类别、颜色或触发类型不正确')
    requireValid(number(c.ap,10)&&number(c.cost,100)&&number(c.bp,1000000)&&number(c.gen,20),'卡牌基础数值超出范围')
    requireValid((absent(c.stock)||number(c.stock,999999))&&(absent(c.maxCopies)||number(c.maxCopies,50)),'持有量或上限不正确')
    requireValid(list(c.traits,40)&&list(c.keywords,50)&&[...c.traits,...c.keywords].every(v=>isText(v,95,1)),'特征或效果标签不正确')
    requireValid((absent(c.group)||isText(c.group,70))&&(absent(c.effect)||isText(c.effect,6000))&&(absent(c.extraTrigger)||isText(c.extraTrigger,6000)),'卡牌描述过长')
    const base=c.official?db.byId.get(c.official):undefined
    if(!absent(c.official))requireValid(base&&!base.sourceId&&c.official===c.sourceId,'缺少官方索引或卡号不一致')
    else requireValid(!db.byId.has(c.sourceId)||!!db.byId.get(c.sourceId)?.sourceId,'缺少与卡号对应的官方索引')
    if(!absent(c.reviewed))requireValid(c.reviewed===true&&base?.reviewed&&base.effect===c.effect,'效果简析与当前索引不符')
  }
  requireValid(poolId(name,items)===token,'卡池内容与版本标识不一致，请从原设备重新导出')
  install(db,row.bundle)
}
function checkedDeck(db:Catalog,d:Deck,saved:boolean){
  keys(d,'series name cards art format savedId sample date')
  requireValid(isText(d.name,160,1)&&isText(d.series,22,1)&&object(d.cards)&&object(d.art)&&(d.format==='asia'||d.format==='basic'),'卡组信息缺失')
  requireValid(Object.keys(d.cards).length<=53&&Object.keys(d.art).every(k=>Object.hasOwn(d.cards,k)&&isText(d.art[k],160,1)),'卡牌版本或种类异常')
  requireValid((absent(d.sample)||bool(d.sample))&&(absent(d.savedId)||id(d.savedId)))
  if(saved)requireValid(id(d.savedId)&&isTime((d as SavedDeck).date),'存档日期或编号错误')
  if('date' in d)requireValid(isTime(d.date),'草稿日期不正确')
  const parsed=readDeck(db,d)
  requireValid(parsed.deck&&parsed.deck.series===d.series,parsed.errors[0]||'构筑校验未通过')
  if(d.sample)requireValid(!saved&&!d.savedId&&signature(d)===signature(initialDeck(db)),'示例草稿标记与实际卡组不一致')
}
function validateWorkspace(db:Catalog,s:WorkspaceData){
  keys(s,'active drafts favorites layout saved')
  requireValid(isText(s.active,22,1)&&object(s.drafts)&&list(s.saved,10000)&&list(s.favorites,60000)&&(s.layout==='list'||s.layout==='grid'),'工作区格式不正确')
  requireValid(Object.hasOwn(s.drafts,s.active)&&Object.keys(s.drafts).length<=db.works.length,'缺少正在编辑的草稿')
  for(const d of s.saved)checkedDeck(db,d,true)
  unique(s.saved.map(d=>d.savedId))
  const index=new Map(s.saved.map(d=>[d.savedId,d.series]))
  for(const [series,d] of Object.entries(s.drafts)){
    checkedDeck(db,d,false)
    requireValid(series===d.series&&(!d.savedId||index.get(d.savedId)===series),'草稿与卡池或存档的引用不一致')
  }
  requireValid(s.favorites.every(key=>db.byId.has(key)),'收藏中存在未收录的卡牌')
  unique(s.favorites)
}
// JSON member order can change when a backup passes through another tool.
// Array order (tokens, instructions, targets) remains significant for replay.
function tokenTable(side:Force){
  return JSON.stringify(side.tokens.map(t=>[t.key,t.name,t.count,t.cost,t.power,t.color,t.skill,t.tags,
    t.fx?.map(effect=>Object.entries(effect).sort(([a],[b])=>a<b?-1:a>b?1:0))]))
}
function checkForce(db:Catalog,f:Force&{original?:Pick<Deck,'art'|'format'>}){
  keys(f,'label series tokens custom origin recipe original')
  requireValid(isText(f.origin,22,1)&&isText(f.label,160,1)&&isText(f.series,160,1)&&bool(f.custom)&&object(f.recipe)&&list(f.tokens,50,1),'对局卡组格式不正确')
  const work=db.titles.get(f.origin)
  if(work)requireValid(work.name===f.series&&!!work.custom===f.custom,'对局作品与索引不符')
  else requireValid(f.custom&&workToken(f.origin),'对局使用了无法识别的作品')
  if(f.original!==undefined){
    keys(f.original,'format art')
    requireValid((f.original.format==='asia'||f.original.format==='basic')&&object(f.original.art),'原始构筑规则不正确')
    for(const [key,v] of Object.entries(f.original.art)){
      const c=db.byId.get(key)
      requireValid(Object.hasOwn(f.recipe,key)&&isText(v,160,1)&&(c?c.prints.some(p=>p.code===v):detachedCard(key)),'对局中的卡牌版本与卡号不符')
    }
  }
  let n=0
  const main:Record<string,number>={}
  for(const t of f.tokens){
    keys(t,'name cost power skill color tags count key fx')
    requireValid(t.fx===undefined||validFx(t.fx,f.tokens.length),'对局卡效或目标编号不正确')
    requireValid(isText(t.name,160,1)&&isText(t.key,48,1)&&number(t.power,11,2)&&number(t.cost,6,1)&&number(t.count,50,1))
    requireValid([...COLORS,'全'].includes(t.color)&&isText(t.skill,8,1)&&Object.hasOwn(ROLES,t.skill)&&list(t.tags,40)&&t.tags.every(k=>number(k,2000)),'对局技能或标签不正确')
    const c=db.byId.get(t.key)
    requireValid(work?c&&c.kind!=='AP'&&c.series===work.id:detachedCard(t.key,f.origin),'对局卡号与卡池不相符')
    requireValid(Object.hasOwn(f.recipe,t.key)&&f.recipe[t.key]===t.count&&!Object.hasOwn(main,t.key),'快照与实际卡组不相符')
    main[t.key]=t.count
    n+=t.count
  }
  requireValid(n===50&&Object.keys(f.recipe).length<=53,'对局必须使用 50 张主卡')
  let ap=0
  for(const [key,count] of Object.entries(f.recipe)){
    if(Object.hasOwn(main,key))continue
    const c=db.byId.get(key)
    requireValid(number(count,3,1)&&(c?c.kind==='AP'&&count<=limitOf(c,f.original?.format??'basic'):detachedCard(key)),'行动点卡信息不正确')
    ap+=count
  }
  requireValid(ap<=3,'行动点卡超出限制')
  if(work){
    const d:Deck={series:f.origin,name:f.label,format:f.original?.format??'basic',cards:main,art:{}}
    // Replays bind their actions to the exact token table, including its order.
    requireValid(snapshotVersion(db,d,f,tokenTable),'对局快照与卡牌数据不一致')
  }
}
function checkGame(db:Catalog,g:RecordGame,over:boolean){
  keys(g,'id date setup steps score title')
  stamp(g)
  const s=g.setup
  keys(s,'v sides styles seed first mode trained batch thinking')
  requireValid(absent(s.thinking)||bool(s.thinking),'AI 思考选项无效')
  requireValid(s.v===RULE&&(s.mode==='play'||s.mode==='auto')&&bool(s.trained)&&number(s.first,1)&&number(s.seed,4294967295)&&(absent(s.batch)||id(s.batch)),'对局设置有误')
  requireValid(list(s.styles,2,2)&&s.styles.every(v=>STYLES.includes(v))&&list(s.sides,2,2)&&list(g.steps,ROUNDS*4)&&list(g.score,2,2)&&(absent(g.title)||isText(g.title,180)),'对局结构不正确')
  for(const f of s.sides)checkForce(db,f)
  let board=begin(s)
  for(const step of g.steps){
    keys(step,'token lane by proposed note trained trace')
    requireValid(verifyTrace(s,board,step),'决策记录与行动前的局面不符')
    requireValid(['human','hint','ai','coach'].includes(step.by)&&(absent(step.note)||isText(step.note,180))&&(absent(step.trained)||bool(step.trained)),'出牌记录不正确')
    requireValid((step.by==='coach')===(step.proposed!==undefined),'缺少原始决策')
    if(step.proposed!==undefined){
      keys(step.proposed,'token lane')
      requireValid(legal(s,board,step.proposed)&&!sameAction(step.proposed,step),'指导前的行动无效')
    }
    board=apply(s,board,step).board
  }
  requireValid(board.over===over&&same(scores(board),g.score),'回放结算与原始比分不一致')
}
function checkLesson(db:Catalog,v:Lesson){
  keys(v,'id date position round second energy defending before after from to name note')
  stamp(v)
  requireValid(isText(v.position,2500,1)&&isText(v.name,160,1)&&isText(v.note,180)&&isText(v.from,200,1)&&isText(v.to,200,1),'指导文字过长')
  const p=JSON.parse(v.position) as unknown[]
  requireValid(list(p,18,18)&&isText(p[0],22,1),'指导局面格式错误')
  const origin=p[0] as string
  requireValid(db.titles.has(origin)||workToken(origin),'指导作品不存在')
  requireValid(number(v.round,ROUNDS,1)&&v.round===p[1]&&number(p[2],2)&&number(p[3],1)&&number(p[4],2)&&v.second===!!p[3]&&v.defending===(p[4]===2),'指导轮次或行动顺序不正确')
  // Each action may resolve eight independent +8 instructions. The opponent
  // can already have taken both actions while the trainee still has one.
  const energyCap=(spent:number)=>3+ROUNDS+2+8*8*spent
  requireValid(number(v.energy,energyCap(p[3] as number))&&v.energy===p[5]&&number(p[6],energyCap(p[4] as number))&&number(p[7],24)&&number(p[8],24)&&number(p[13],2)&&number(p[14],2),'指导分数或资源超出范围')
  for(const row of p.slice(9,13))requireValid(Array.isArray(row)&&row.length===3&&row.every(n=>number(n,160)),'指导战力超出范围')
  // Drawing extra cards can leave more than the opening five in hand.
  for(const [i,hand] of p.slice(15).entries()){
    requireValid(Array.isArray(hand)&&hand.length<=(i===0?MAIN:2)&&hand.every(k=>typeof k==='string'&&(db.titles.has(origin)?db.byId.get(k)?.series===origin:detachedCard(k,origin))),'指导手牌缺少对应的卡号')
  }
  for(const a of [v.before,v.after]){
    keys(a,'id lane skill focus cost deficit price gain')
    requireValid(isText(a.id,48,1)&&isText(a.skill,10,1),'指导动作的技能或编号不正确')
    const pass=a.id==='pass'
    requireValid(pass?a.skill==='停手'&&a.lane===-1&&a.cost===0:
      (p[15] as string[]).includes(a.id)&&Object.hasOwn(ROLES,a.skill)&&number(a.cost,Math.min(6,v.energy),1)&&number(a.lane,2),'指导中的行动超出手牌或能量范围')
    requireValid(a.focus===(a.lane===p[2])&&number(a.deficit,1,-1)&&number(a.gain,1,-1)&&a.price===(pass?0:Math.floor(3*a.cost/v.energy)),'指导行动特征有误')
  }
  requireValid(v.before.id!==v.after.id||v.before.lane!==v.after.lane,'指导前后行动相同')
}

// All references are resolved against an isolated copy. Previewing an archive
// never registers a user pool in the running app, even on a validation failure.
export function readBackup(source:string,db:Catalog):Archive{
  requireValid(source.length<=ARCHIVE_LIMIT,'备份超过 64 MB')
  let file:Archive
  try{file=JSON.parse(source.replace(/^\ufeff/,''))}catch{throw Error('无法解析备份，请选取本工具导出的 JSON 文件')}
  requireValid(file?.format==='ua-deck-studio'&&file.version===1&&file.edition===EDITION,'请选择本版本导出的完整备份文件')
  keys(file,'format version edition created workspace pools matches lessons scratch')
  requireValid(isTime(file.created)&&list(file.pools,800)&&list(file.matches,12000)&&list(file.lessons,30000)&&list(file.scratch,1),'备份清单不完整或超出容量限制')
  const base:Catalog={works:db.works.filter(w=>!w.custom),titles:new Map(),byId:new Map(),all:db.all.filter(c=>!c.sourceId)}
  for(const w of base.works)base.titles.set(w.id,w)
  for(const c of base.all)base.byId.set(c.id,c)
  let total=0
  for(const row of file.pools){
    validatePool(base,row)
    total+=row.bundle.items.length
    requireValid(total<=60000,'自定义卡牌总数超过 60,000')
  }
  validateWorkspace(base,file.workspace)
  // A standalone replay can omit its original user pool. If the receiving
  // device still has it, recompile the side against that known pool as well.
  for(const work of db.works)if(work.custom&&!base.titles.has(work.id)){
    base.titles.set(work.id,work)
    for(const card of [...work.cards,...work.apCards])base.byId.set(card.id,card)
  }
  for(const g of file.matches)checkGame(base,g,true)
  for(const s of file.scratch){
    keys(s,'id game guide')
    requireValid(s.id==='arena'&&bool(s.guide),'未完成的对局信息无效')
    checkGame(base,s.game,false)
  }
  for(const correction of file.lessons)checkLesson(base,correction)
  unique(file.pools.map(p=>p.id))
  unique(file.matches.map(g=>g.id).concat(file.scratch.map(s=>s.game.id)))
  unique(file.lessons.map(l=>l.id))
  return file
}


function placeRecord<T>(byId:Map<string,T>,row:T,key:(v:T)=>string,rename:(v:T,id:string)=>T,equal:(a:T,b:T)=>boolean=same){
  const original=key(row)
  let candidate=row,serial=1
  for(;;){
    const k=key(candidate),previous=byId.get(k)
    if(!previous){byId.set(k,candidate);return {k,candidate}}
    if(equal(previous,candidate))return {k,candidate:null}
    candidate=rename(row,original.slice(0,108)+'.'+(++serial))
  }
}
const signature=(d:Deck)=>JSON.stringify([d.name,d.series,d.format,d.cards,d.art])
function combine<T extends {id:string}>(present:T[],received:T[]){
  const byId=new Map(present.map(r=>[r.id,r])),newRows:T[]=[]
  for(const row of received){
    const added=placeRecord(byId,row,r=>r.id,(r,id)=>({...r,id}))
    if(added.candidate)newRows.push(added.candidate)
  }
  return newRows
}
export function planMerge(current:Archive,file:Archive){
  const existing=new Map(current.pools.map(p=>[p.id,p.bundle]))
  const pools=file.pools.filter(p=>{
    const prior=existing.get(p.id)
    requireValid(!prior||same(prior,p.bundle),'卡池编号冲突，请先在原设备重新导出')
    return !prior
  })
  const local=current.workspace,incoming=file.workspace
  const savedIndex=new Map(local.saved.map(d=>[d.savedId,d]))
  const remap=new Map<string,string>()
  const additions:SavedDeck[]=[]
  const add=(d:SavedDeck)=>{
    const placed=placeRecord(savedIndex,d,r=>r.savedId,(r,savedId)=>({...r,savedId}),
      (a,b)=>a.date===b.date&&signature(a)===signature(b))
    if(placed.candidate)additions.push(placed.candidate)
    return placed.k
  }
  for(const d of incoming.saved)remap.set(d.savedId,add(d))
  const drafts={...local.drafts}
  const existingDecks=new Set([...savedIndex.values()].map(signature))
  let draftCount=0,converted=0
  for(const [k,d] of Object.entries(incoming.drafts)){
    if(!drafts[k]||drafts[k].sample&&!d.sample){
      drafts[k]={...d,savedId:d.savedId?remap.get(d.savedId):undefined}
      draftCount++
    }else if(!d.sample&&signature(drafts[k])!==signature(d)&&!existingDecks.has(signature(d))){
      const before=additions.length
      const slot='draft-'+k+'-'+file.created.toString(36)
      const copy={...d,savedId:slot,date:file.created,name:title(d.name+' · 导入草稿'),sample:false}
      if(!existingDecks.has(signature(copy)))add(copy)
      if(additions.length>before)converted++
    }
  }
  const fresh=Object.values(local.drafts).every(d=>d.sample)&&!local.saved.length&&!local.favorites.length
  const extraFav=incoming.favorites.filter(v=>!local.favorites.includes(v))
  const workspace:WorkspaceData={drafts,active:fresh?incoming.active:local.active,layout:fresh?incoming.layout:local.layout,
    saved:[...local.saved,...additions],favorites:[...local.favorites,...extraFav]}
  const matches=combine(current.matches.concat(current.scratch.map(s=>s.game)),file.matches)
  const lessons=combine(current.lessons,file.lessons)
  const pending=file.scratch[0]
  const scratch=pending&&!current.scratch.length&&!current.matches.some(g=>g.id===pending.game.id)?[pending]:[]
  const liveConflict=!!pending&&!scratch.length&&!same(current.scratch[0],pending)
  const counts:[string,number,number][]=[
    ['导入卡池',file.pools.length,pools.length],['卡组存档',incoming.saved.length,additions.length-converted],
    ['草稿',Object.keys(incoming.drafts).length,draftCount+converted],['收藏',incoming.favorites.length,extraFav.length],
    ['对局记录',file.matches.length,matches.length],['指导记录',file.lessons.length,lessons.length],
    ['未完对局',file.scratch.length,scratch.length],
  ]
  return {counts,converted,liveConflict,workspace,pools,matches,lessons,scratch,extra:counts.reduce((n,c)=>n+c[2],0)}
}
export type Merge=ReturnType<typeof planMerge>

// Use insertions only. If quota is exhausted while saving different stores,
// earlier rows stay intact and a second merge recognises every previous insert.
export async function commitMerge(key:string,original:Archive,plan:Merge){
  const current=await snapshot(original.workspace)
  const unchanged=()=>{
    const text=localStorage.getItem(key)
    return text&&same(original.workspace,JSON.parse(text))
  }
  requireValid(unchanged()&&same(current.pools,original.pools)&&same(current.matches,original.matches)&&same(current.lessons,original.lessons)&&same(current.scratch,original.scratch),
    '本机数据在预览后有变动，请结束批量对局或其他窗口中的编辑，再重新预览。')
  try{
    if(plan.pools.length)await editRows('pools',plan.pools)
    if(plan.matches.length)await editRows('matches',plan.matches)
    if(plan.lessons.length)await editRows('lessons',plan.lessons)
    if(plan.scratch.length)await editRows('scratch',plan.scratch)
    requireValid(unchanged())
    localStorage.setItem(key,JSON.stringify(plan.workspace))
  }catch{
    throw Error('合并未全部完成。请检查浏览器存储空间及其他打开的窗口，刷新后可重试。已写入的记录会自动去重。')
  }
}
