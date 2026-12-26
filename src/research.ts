import {capacity,displayId,limitOf,validate,type Card,type Work,type Catalog} from './cards.ts'
import {jointProbability,probability,type Profile} from './analysis.ts'
import {cardModel,indexWork,snapshot} from './model.ts'
import {routes} from './routes.ts'
import {conditionKey,isStrong,type LinkGroup} from './synergy.ts'
import {plansFor,themes,type Plan} from './engines.ts'
import {qualifies} from './constraints.ts'

export const methodology=[
  '从正文和触发栏分别提取动作。联动只取正文的己方候选，每个候选须同时满足已识别约束。动态条件、例外和实际施放时机需复核。',
  '同名低费仅用于缺少明确底牌文字的突袭推断。点名与数值筛选采用逐卡匹配。若同一卡号还有别的副本，联动统计仍只计算不同卡号。',
  '结构分用于比较同一方案的初稿和调整稿，按费用偏好和体系设定评分。它不能预测实战胜率。起手取 7 张，第二手暂时移出第一手。',
  '联动同抽统计起手同时出现发动牌和任一合适目标，按卡号合并备选项。看顶命中率以已知手中有一张发动牌、其余 49 张位置未知为条件，计入符合筛选的其他同号副本。',
]
const label=(c:Card)=>displayId(c)+' '+c.name
export function linkChances(g:LinkGroup,p:Plan){
  if(!p.deck||!p.stats)return null
  const deck=p.deck,src=deck.cards[g.source.id]||0
  if(!src||g.truncated)return null
  const held=[...new Set(g.targets.filter(t=>t.id!==g.source.id&&deck.cards[t.id]>0))]
  const copies=held.reduce((n,t)=>n+deck.cards[t.id],0)
  const seen=g.fragment.normalize('NFKC').match(/(?:查看|翻开|观看|观看了|检视)(?:己方|自己)?(?:牌库|牌组)(?:顶|上方)(?:的)?\s*(\d+)\s*张/)
  const depthHint=g.rule?.top??Number(seen?.[1])
  const depth=depthHint>0&&depthHint<p.stats.total&&g.rule?.zone==='牌库'?depthHint:null
  const searchCopies=copies+(g.rule&&qualifies(g.source,g.rule)?src-1:0)
  const mode=g.kind==='同名候选'?'推断':g.kind==='突袭点名'?'明示':'条件匹配'
  return {source:label(g.source),kind:g.kind,mode,reason:g.reason,fragment:g.fragment,sourceCopies:src,targetCopies:copies,
    targets:held.map(t=>({name:label(t),qty:deck.cards[t.id]})),
    joint:jointProbability(p.stats.total,src,copies),top:depth,searchCopies:depth?searchCopies:null,hit:depth!==null?probability(p.stats.total-1,searchCopies,1,depth):null}
}
// Only quote a combined probability when every source references every
// target and the two sets are disjoint. Other cases keep per-source odds.
function commonOdds(p:Plan,groups:Map<Card,LinkGroup[]>){
  const {deck,common,stats}=p
  if(!deck||!common||!stats)return null
  const sources=common.sources.filter(t=>deck.cards[t.id]>0)
  const hits=common.targets.filter(t=>deck.cards[t.id]>0)
  if(!sources.length||!hits.length||sources.some(c=>hits.includes(c)))return null
  if(!sources.every(c=>groups.get(c)?.some(g=>!g.truncated&&g.rule&&conditionKey(g.rule)===common.predicate&&hits.every(t=>g.targets.includes(t)))))return null
  const n=(cards:Card[])=>cards.reduce((sum,c)=>sum+deck.cards[c.id],0)
  const rows=(cards:Card[])=>cards.map(c=>({id:displayId(c),name:c.name,copies:deck.cards[c.id]}))
  return {condition:common.condition,sources:rows(sources),targets:rows(hits),sourceCopies:n(sources),targetCopies:n(hits),
    joint:jointProbability(stats.total,n(sources),n(hits))}
}
function planData(db:Catalog,work:Work,p:Plan){
  const {quality:q,stats,deck}=p
  const header={name:[p.palette==='全'?'通用':p.palette,p.label].join(' · '),basis:p.category,profile:p.profile,palette:p.palette,
    themeCount:p.density,anchors:p.core.map(label),evidence:p.evidence,mixed:p.mixed,capacity:p.capacity,sameColorCapacity:p.oneColor}
  if(!q||!stats||!deck)return {...header,ready:false as const,shortage:Math.max(0,50-p.capacity)}
  const errs=validate(db,deck,true)
  if(errs.length)throw Error(errs.join('、'))
  const groups=indexWork(work).groups
  const chosen=stats.entries.filter(e=>e.card.kind!=='AP').sort((a,b)=>a.card.cost-b.card.cost||displayId(a.card).localeCompare(displayId(b.card)))
  const links=chosen.flatMap(({card})=>(groups.get(card)??[]).map(g=>linkChances(g,p)).filter(x=>x!==null)).sort((a,b)=>(b.joint??0)-(a.joint??0))
  const find=(key:string)=>db.byId.has(key)?label(db.byId.get(key)!):key
  const swaps=q.swaps.map(s=>({...s,out:find(s.out),in:find(s.in)}))
  const slots=chosen.map(({card:c,qty})=>{
    const explain=q.reasons[c.id]
    const m=cardModel(c)
    const partners=links.filter(l=>l.source===label(c)&&l.targetCopies>0).flatMap(l=>l.targets.map(t=>t.name))
    return {number:displayId(c),name:c.name,qty,cost:c.cost,color:c.color,limit:limitOf(c,deck.format),core:p.members.includes(c),type:c.kind,roles:m.roles,
      source:m.source,reasons:explain?.reasons.map(s=>s.replace(/Z[A-Z0-9]+~\d+/g,find))??[],partners:[...new Set(partners)]}
  })
  const unresolved=chosen.flatMap(({card})=>(groups.get(card)??[]).flatMap(g=>{
    const r=linkChances(g,p)
    if(g.truncated)return [label(card)+' 的候选集合较大，未计入联动']
    if(r&&r.targetCopies===0&&(isStrong(g)||g.kind==='突袭点名'||g.kind==='点名配合'))return [label(card)+' · '+g.reason+'，构筑内未找到不同卡号的搭档']
    return []
  }))
  if(p.mixed)unresolved.push('单色库存不足，补入了其他颜色。请确认前期供能。')
  const incomplete=slots.filter(c=>c.source==='索引线索'||c.source==='仅参数').reduce((n,c)=>n+c.qty,0)
  if(incomplete)unresolved.push('有 '+incomplete+' 张主卡缺少正文解读，功能和联动仅供参考。')
  return {...header,ready:true as const,before:q.before,after:q.after,slots,links,swaps,unresolved,common:commonOdds(p,groups),
    curve:stats.powers,triggers:stats.triggers,colors:stats.colors,total:stats.total,types:stats.kinds}
}
export function research(db:Catalog,w:Work,profile?:Profile){
  const {groups}=indexWork(w)
  const plans=plansFor(db,w,'asia',profile).map(p=>planData(db,w,p))
  const main=w.cards.map(c=>{
    const data=snapshot(w,c)
    const links=(groups.get(c)??[]).map(g=>({kind:g.kind,reason:g.reason,fragment:g.fragment,
      targets:g.targets.map(displayId),truncated:g.truncated??false}))
    return {...data,links,limit:limitOf(c,'asia')}
  })
  const themesByColor=(w.colors.length?w.colors:['全']).map(color=>{
    const pool=w.cards.filter(c=>(c.color===color||c.color==='全')&&limitOf(c,'asia')>0)
    const {results}=themes(pool,groups)
    return {color,capacity:capacity(pool),topics:results.map(t=>({basis:t.category,name:t.label,members:[...t.cards].map(displayId)}))}
  })
  const paths=routes(w.cards.filter(c=>limitOf(c,'asia')>0),groups).map(g=>({
    kind:g.kind,from:label(g.from),use:label(g.use),via:g.via,need:g.need,note:g.note,choices:g.choices.map(label),
    included:plans.flatMap((p,i)=>{
      if(!p.ready)return []
      const ids=new Set(p.slots.map(c=>c.number))
      return ids.has(displayId(g.from))&&ids.has(displayId(g.use))&&(!g.choices.length||g.choices.some(t=>ids.has(displayId(t))))?[i+1]:[]
    })
  }))
  return {paths,series:w.name,code:w.id,main:w.cards.length,ap:w.apCards.length,capacity:capacity(w.cards),
    fullText:main.filter(m=>m.text).length,noText:main.filter(m=>m.source==='无正文').length,
    clauses:main.reduce((n,m)=>n+m.clauses.length,0),review:main.filter(m=>m.review||m.trigger.review).map(m=>m.id),
    themesByColor,plans,cards:main}
}
export type Research=ReturnType<typeof research>
