/**
 * Compare complete, legal 50-card constructions under ONE fixed target.
 * This is a transparent structural objective, never a probability of winning.
 * The single-card exchange pass never spends stock outside the requested pool.
 */
import {limitOf,limited,MAIN,displayId,clean,validate,type Card,type Deck,type Color,type Catalog} from './cards.ts'
import {choose,probability,PROFILES,type Profile} from './analysis.ts'
import {cardModel} from './model.ts'
import {raidNames} from './synergy.ts'
import {evidenceFor,targetCode} from './evidence.ts'

export type LinkEvidence={from:Card;to:Card;keyword:string}
export type BuildOptions={
  focus?:ReadonlyMap<string,number>;mixed?:boolean;members?:ReadonlySet<Card>
  pairs?:readonly LinkEvidence[];optimize?:boolean
}
export type QualityMetrics={
  score:number;starters:number;opening:number;redraw:number;chain:number;early:number;supply:number
  curveError:number;core:number;links:number;draw:number;control:number;finishers:number
  offColor:number;singles:number;triggered:number;curve:number[];missingBases:number
}
export type ChoiceReason={
  qty:number;locked:number;limit:number;roles:string[];reasons:string[];partners:string[]
}
export type Exchange={out:string;in:string;gain:number;reason:string}
export type QualityReport={
  before:QualityMetrics;after:QualityMetrics;swaps:Exchange[]
  reasons:Record<string,ChoiceReason>
}
const raidCache=new WeakMap<Card,{key:string;bases:string[];printed:string}>()
export function raidInfo(c:Card){
  const prior=raidCache.get(c)
  if(prior)return prior
  const original=evidenceFor(c)
  const bases=original?(original.raid?.status==='exact'?original.raid.targets.map(targetCode):[]):raidNames(c).map(clean).filter(Boolean)
  const result={key:clean(c.name),bases:[...new Set(bases)],printed:targetCode(displayId(c))}
  raidCache.set(c,result)
  return result
}
type Link={source:Slot;target:Slot;label:string}
type Slot={
  card:Card;qty:number;lock:number;max:number;bin:number;off:number;starter:number;early:number;supply:number
  core:number;focus:number;draw:number;control:number;end:number;limited:number;triggered:number
  edges:Link[];linked:boolean;latent:boolean;used:number;bases:Slot[]
}
type Counts={
  curve:number[];starters:number;early:number;supply:number;core:number;focus:number;draw:number
  control:number;finishers:number;off:number;singles:number;triggered:number;special:number;actors:number
  fields:number;limits:Record<string,number>
}
const any=(v:readonly string[],keys:string[])=>keys.some(k=>v.includes(k))
const roleCache=new WeakMap<Card,{draw:number;control:number;end:number}>()
function functionsOf(c:Card){
  const cached=roleCache.get(c)
  if(cached)return cached
  // Search hits may come from trigger text or prohibitions. Do not count
  // speculative index cues as confirmed draw, removal or finishing power.
  const roles=c.effect?cardModel(c).roles:c.keywords
  const draw=+(any(roles,['检索','抽牌','抽卡','回收'])||c.trigger==='DRAW')
  const control=+(any(roles,['压制','控场','削弱','狙击'])||c.trigger==='SPECIAL')
  const end=+(c.kind==='角色'&&(c.bp>=4000||c.keywords.some(k=>/^(?:伤害|二次攻击|冲击 )/.test(k))))
  const data={draw,control,end}
  roleCache.set(c,data)
  return data
}
// For a fixed opening hand, "no zero producer" and "only early producer is
// one zero" are disjoint failures. This counts distinct physical cards.
type Odds={opening:number[];redraw:number[];one:number[]}
let memo:Odds|undefined
function odds(){
  if(memo)return memo
  const n=Array.from({length:MAIN+1},(_,i)=>i)
  memo={
    opening:n.map(i=>probability(MAIN,i)!),redraw:n.map(i=>probability(MAIN,i,1,7,true)!),
    one:n.map(i=>choose(MAIN-i,6)/choose(MAIN,7))
  }
  return memo
}
function shell(db:Catalog,d:Deck,locked:Deck|undefined,palette:Color,style:Profile,opt:BuildOptions){
  const catalog=db.titles.get(d.series)!
  const target=PROFILES[style],chances=odds()
  const cards=catalog.cards.filter(c=>d.cards[c.id]||opt.mixed||c.color===palette||c.color==='全')
  const rows:Slot[]=cards.map(c=>{
    const off=+(c.color!==palette&&c.color!=='全')
    const generator=!off&&c.kind!=='事件'&&c.ap===1&&c.gen>0
    return {
      card:c,qty:d.cards[c.id]||0,lock:locked?.cards[c.id]||0,max:limitOf(c,d.format),bin:Math.min(c.cost,7),off,
      starter:+(generator&&c.cost===0),early:+(generator&&c.cost<=2),supply:generator&&c.cost<=3?Math.min(2,c.gen):0,
      core:+!!opt.members?.has(c),focus:Math.min(9,Math.max(0,opt.focus?.get(c.id)||0)),...functionsOf(c),
      limited:+limited(c.trigger),triggered:+!!c.trigger,edges:[],linked:false,latent:false,used:0,bases:[]
    }
  })
  const byId=new Map(rows.map(r=>[r.card.id,r]))
  const origins:Slot[]=[]
  const connect=(s:Slot|undefined,t:Slot|undefined,label:string)=>{
    if(!s||!t||s===t||!s.max||!t.max||s.edges.length>=24||t.edges.length>=24)return
    if(s.edges.some(e=>e.source===s&&e.target===t))return
    if(!s.latent)origins.push(s)
    const edge={source:s,target:t,label}
    s.latent=true;s.edges.push(edge);t.edges.push(edge)
  }
  if(opt.pairs){
    // Keep explicit references before broader target candidates, and cap
    // repeated hits on a single source or destination.
    for(const tier of [0,1,2])for(const pair of opt.pairs){
      const order=/^(?:数值配合|特征配合|目标要求)/.test(pair.keyword)?2:pair.keyword.startsWith('同名候选')?1:0
      if(tier===order)connect(byId.get(pair.from.id),byId.get(pair.to.id),pair.keyword)
    }
  }else{
    const names=new Map<string,Slot[]>()
    for(const r of rows)if(r.card.kind==='角色'){
      for(const name of new Set([raidInfo(r.card).key,clean(r.card.original),raidInfo(r.card).printed])){
        if(!names.has(name))names.set(name,[])
        const group=names.get(name)!
        if(group.length<32)group.push(r)
      }
    }
    for(const r of rows){
      const raid=raidInfo(r.card)
      for(const base of raid.bases)for(const t of names.get(base)??[])if(t.card.cost<r.card.cost){
        connect(r,t,base===raid.key?'同名低费突袭候选':'突袭点名')
      }
    }
  }
  // Independently track explicit raid bases. A generic trait partner cannot
  // replace them, even if the capped general synergy score is already full.
  const indexed=new Map(rows.map(r=>[displayId(r.card),r]))
  const supported:Slot[]=[]
  for(const r of rows){
    if(!r.max||r.card.kind!=='角色')continue
    const declaration=evidenceFor(r.card)?.raid
    if(declaration?.status==='exact'){
      for(const code of declaration.targets){
        const t=indexed.get(code)
        if(t&&t.max&&t!==r&&t.card.kind==='角色'&&t.card.cost<r.card.cost)r.bases.push(t)
      }
    }else if(!evidenceFor(r.card)){
      for(const e of r.edges)if(e.source===r&&e.label.startsWith('突袭点名')&&
        e.target.card.kind==='角色'&&e.target.card.cost<r.card.cost)r.bases.push(e.target)
    }
    if(r.bases.length)supported.push(r)
  }
  const missingBases=()=>{
    let gaps=0
    for(const r of supported)if(r.qty&&!r.bases.some(t=>t.qty))gaps++
    return gaps
  }
  const counts:Counts={
    curve:Array(8).fill(0),starters:0,early:0,supply:0,core:0,focus:0,draw:0,control:0,finishers:0,
    off:0,singles:0,triggered:0,special:0,actors:0,fields:0,limits:{SPECIAL:0,FINAL:0,COLOR:0}
  }
  function change(r:Slot,n:number){
    const x=counts
    x.singles+=+(r.qty+n===1)- +(r.qty===1)
    r.qty+=n
    x.curve[r.bin]+=n
    x.off+=r.off*n
    x.starters+=r.starter*n
    x.early+=r.early*n
    x.supply+=r.supply*n
    x.core+=r.core*n
    x.focus+=r.focus*n
    x.draw+=r.draw*n
    x.control+=r.control*n
    x.finishers+=r.end*n
    x.triggered+=r.triggered*n
    if(r.limited){
      x.special+=n
      x.limits[r.card.trigger]+=n
    }
    if(r.card.kind==='角色')x.actors+=n
    if(r.card.kind==='场地')x.fields+=n
  }
  for(const r of rows)if(r.qty){const qty=r.qty;r.qty=0;change(r,qty)}
  const earlyTarget=target[0]+target[1]+target[2]-2
  const supplyTarget=earlyTarget+target[3]-2
  const withCore=!!opt.members?.size
  const withFocus=!!opt.focus?.size
  const withPairs=origins.length>0
  const divisor=80+(withCore?9:0)+(withFocus?4:0)+(withPairs?7:0)
  const distance=()=>{
    let n=0
    for(let i=0;i<8;i++)n+=Math.abs(target[i]-counts.curve[i])
    return n/2
  }
  const chain=()=>Math.max(0,chances.opening[counts.starters]-counts.starters*chances.one[counts.early])
  // At most one supporting partner contributes per distinct source. A target
  // shared by multiple sources splits its own bonus between those sources.
  // Use a reusable counter to avoid allocating sets during candidate scoring.
  const used:Slot[]=[]
  let links=0
  function linkedValue(mark=false){
    links=0
    if(!withPairs)return 0
    for(let j=0;j<used.length;j++)used[j].used=0
    used.length=0
    let value=0
    for(const s of origins){
      if(!s.qty)continue
      let target:Slot|undefined
      for(const e of s.edges){
        if(e.source!==s||!e.target.qty)continue
        if(!target||e.target.qty>target.qty)target=e.target
      }
      if(!target)continue
      links++
      if(mark){s.linked=true;target.linked=true}
      const prior=target.used
      const next=prior+s.qty
      if(!prior)used.push(target)
      target.used=next
      value+=Math.min(next,3,target.qty)-Math.min(prior,3,target.qty)
    }
    return value
  }
  const score=(curve:number,linkValue:number)=>{
    const x=counts
    // 22 opening, 12 energy, 14 curve, 5 types, 14 tactical coverage,
    // 9 trigger coverage, 4 repeatability. Normalize only applicable extras.
    let points=9*chances.opening[x.starters]+7*chain()+6*Math.min(1,x.starters/target[0])
    points+=4*Math.min(1,x.early/earlyTarget)+4*Math.min(1,x.supply/supplyTarget)+4*Math.max(0,1-x.off/10)
    points+=14/(1+.085*curve)
    const actorShort=Math.max(0,37-x.actors,x.actors-43)
    points+=Math.max(0,5-.48*actorShort-.65*Math.max(0,x.fields-3))
    points+=5*Math.min(1,x.draw/7)+4*Math.min(1,x.control/6)+5*Math.min(1,x.finishers/(style==='低费'?8:11))
    points+=6*Math.min(1,x.triggered/32)+3*x.special/12
    points+=Math.max(0,4-.62*x.singles)
    if(withCore)points+=9*Math.min(1,x.core/32)
    if(withFocus)points+=4*Math.min(1,x.focus/165)
    if(withPairs)points+=7*Math.min(1,linkValue/Math.min(10,3*origins.length))
    // This is a soft preference, never a new legality requirement.
    return Math.max(0,100*points/divisor-1.5*missingBases())
  }
  function metrics():QualityMetrics{
    const x=counts,curveError=distance()
    const value=score(curveError,linkedValue())
    return {
      score:+value.toFixed(2),starters:x.starters,opening:chances.opening[x.starters],redraw:chances.redraw[x.starters],
      chain:chain(),early:x.early,supply:x.supply,curveError,core:x.core,links,draw:x.draw,control:x.control,
      finishers:x.finishers,offColor:x.off,singles:x.singles,triggered:x.triggered,curve:[...x.curve],missingBases:missingBases()
    }
  }
  const before=metrics()
  // Local search is bounded even with very large user-supplied card pools.
  // Keep the best options per cost bin rather than trimming all high costs.
  const shortlist=()=>{
    const available=rows.filter(r=>r.qty<r.max&&(opt.mixed||!r.off))
    if(available.length<=96)return available
    const buckets:Slot[][]=target.map(()=>[])
    const rank=(r:Slot)=>r.focus+5*r.core+4*r.starter+2*r.early+r.supply+2*r.limited+r.triggered+r.draw+r.control+r.end-4*r.off+ +(r.qty>0)
    for(const r of available)buckets[r.bin].push(r)
    return buckets.flatMap(b=>b.sort((a,b)=>rank(b)-rank(a)).slice(0,12))
  }
  function exchange(){
    const x=counts,curve=distance(),link=linkedValue(true)
    const prior=score(curve,link),oldLinks=links,oldCore=x.core,oldSupply=x.supply
    const oldDraw=x.draw,oldControl=x.control,oldFinish=x.finishers,gaps=missingBases()
    let best=prior+.05,remove:Slot|undefined,add:Slot|undefined
    const candidates=shortlist()
    for(const out of rows){
      if(out.qty<=out.lock||out.qty===1&&(out.linked||out.core||out.focus>=3))continue
      change(out,-1)
      for(const into of candidates){
        if(out===into||into.core<out.core||into.off>out.off||into.starter<out.starter)continue
        if(into.limited&&x.limits[into.card.trigger]>=4)continue
        if(into.early<out.early||into.supply<out.supply||into.limited<out.limited)continue
        // Equal printed supply is not interchangeable if the replacement
        // needs a higher starting balance. Preserve a valid play order up to
        // four energy for every draw that contained the outgoing producer.
        if(out.supply>0&&(into.bin>out.bin||into.card.gen<out.card.gen))continue
        if((into.draw<out.draw&&oldDraw<=7)||(into.control<out.control&&oldControl<=6))continue
        if(into.end<out.end&&oldFinish<=(style==='低费'?8:11))continue
        // Never give up the final copy of an existing core or linked piece.
        if(out.focus>into.focus+1.6&&out.focus>=3)continue
        const nextCurve=out.bin===into.bin?curve:curve+
          +(x.curve[out.bin]<target[out.bin])- +(x.curve[into.bin]<target[into.bin])
        if(nextCurve>curve&&!(into.starter>out.starter&&nextCurve<=before.curveError+1))continue
        change(into,1)
        const nextLinks=(out.edges.length||into.edges.length)?linkedValue():link
        const value=score(nextCurve,nextLinks)
        if(value>best+1e-8&&(!(out.edges.length||into.edges.length)||links>=oldLinks)&&nextLinks>=link){
          best=value;remove=out;add=into
        }
        change(into,-1)
      }
      change(out,1)
    }
    if(!remove||!add)return null
    change(remove,-1);change(add,1)
    const why:string[]=[]
    if(gaps>missingBases())why.push(supported.some(r=>r.qty&&r.bases.includes(add!))?'补齐突袭低费底座':'减少缺少低费底座的配置')
    if(add.starter>remove.starter)why.push('增加同色零费产能')
    if(add.early>remove.early)why.push('补足低费展开')
    if(x.supply>oldSupply)why.push('提高 3 费以内供能')
    if(add.off<remove.off)why.push('减少异色需求')
    if(distance()<curve)why.push('缩小费用曲线偏差')
    if(x.core>oldCore)why.push('增加体系牌')
    if(linkedValue()>link)why.push('补强联动搭档')
    if(add.draw>remove.draw)why.push('增加手牌补充')
    if(add.control>remove.control)why.push('补入干扰手段')
    if(add.end>remove.end)why.push('补入高战力或伤害手段')
    if(add.triggered>remove.triggered||add.limited>remove.limited)why.push('提高触发覆盖')
    if(add.qty===2||!remove.qty)why.push('减少单张配置')
    if(!why.length)why.push(add.focus>remove.focus?'增加体系关联度':'调整角色与非角色比例')
    const gain=+(+best.toFixed(2)- +prior.toFixed(2)).toFixed(2)
    return {out:remove.card.id,in:add.card.id,gain,reason:why.slice(0,3).join('，')}
  }
  return {rows,before,metrics,exchange}
}

export function gradeDeck(db:Catalog,d:Deck,color:Color,profile:Profile='均衡',opt:BuildOptions={}):QualityMetrics{
  const errors=validate(db,d,true)
  if(errors.length)throw Error(errors[0])
  return shell(db,d,undefined,color,profile,opt).before
}

function explain(r:Slot,after:QualityMetrics,target:number[],palette:Color):ChoiceReason{
  const c=r.card,roles:string[]=[],reasons:string[]=[],partners:string[]=[]
  const add=(role:string,text:string)=>{roles.push(role);reasons.push(text)}
  if(r.lock)add('预置','保留你预先加入的 '+r.lock+' 张')
  if(r.core)add('体系','符合当前体系筛选，组内共 '+after.core+' 张体系牌')
  const tone=c.color==='全'?'通用':palette+'色'
  if(r.starter)add('起手',tone+'零费产能，消耗 1 AP，提供 '+c.gen+' 点能量')
  else if(r.early)add('展开',tone+'低费产能，'+c.cost+' 费提供 '+c.gen+' 点能量')
  else if(r.supply)add('供能',tone+c.cost+' 费产能，提供 '+c.gen+' 点能量')
  if(r.draw)add('补牌',c.trigger==='DRAW'?'带抽卡触发，计入手牌补充':'效果标记涉及抽牌、检索或回收')
  if(r.control)add('干扰',c.trigger==='SPECIAL'?'带特殊触发，提供干扰候选':'效果标记涉及控场、削弱或压制')
  if(r.end)add('进攻',c.bp>=4000?'基础 BP '+c.bp+'，提供高战力角色':'具备冲击、伤害或二次攻击关键词')
  if(r.off)add('异色','非主色补位，需额外核对'+c.color+'色供能')
  for(const e of r.edges){
    const mate=e.source===r?e.target:e.source
    if(!mate.qty||partners.includes(mate.card.id))continue
    partners.push(mate.card.id)
    if(partners.length<=2)add('联动',e.label+' · '+mate.card.name+'（'+displayId(mate.card)+'）×'+mate.qty)
  }
  if(r.bases.length){
    const qty=r.bases.reduce((n,t)=>n+t.qty,0)
    reasons.push(qty?'突袭可搭配 '+qty+' 张低费底座':'当前未投入点名的低费底座，需核对展开方式')
  }
  if(c.trigger&&!r.draw&&!r.control)add('触发',c.trigger+' 触发，组内共 '+after.triggered+' 张触发牌')
  add('曲线',(r.bin===7?'7 费及以上':r.bin+' 费')+'档 '+after.curve[r.bin]+' 张，目标 '+target[r.bin]+' 张')
  if(r.qty>=3)add('复数配置','同号放入 '+r.qty+' 张，提高重复抽到的机会')
  if(c.stock!==undefined&&c.stock===r.qty)reasons.push('使用全部 '+c.stock+' 张库存')
  return {qty:r.qty,locked:r.lock,limit:r.max,roles:[...new Set(roles)],reasons,partners}
}
export function refineDraft(db:Catalog,draft:Deck,locked:Deck,color:Color,profile:Profile,opt:BuildOptions){
  const plan=shell(db,draft,locked,color,profile,opt)
  const swaps:Exchange[]=[]
  const cards={...draft.cards}
  const budget=opt.optimize===false?0:opt.members?5:3
  for(let i=0;i<budget;i++){
    const move=plan.exchange()
    if(!move)break
    swaps.push(move)
    if(--cards[move.out]===0)delete cards[move.out]
    cards[move.in]=(cards[move.in]||0)+1
  }
  const after=plan.metrics()
  const reasons:Record<string,ChoiceReason>={}
  for(const s of plan.rows)if(s.qty)reasons[s.card.id]=explain(s,after,PROFILES[profile],color)
  for(const [id,n] of Object.entries(locked.cards)){
    const c=db.byId.get(id)!
    if(c.kind==='AP')reasons[id]={qty:n,locked:n,limit:limitOf(c,draft.format),roles:['行动点'],reasons:['另计的行动点卡，不占主卡组名额'],partners:[]}
  }
  const quality:QualityReport={before:plan.before,after,swaps,reasons}
  return {deck:{...draft,cards},quality}
}
