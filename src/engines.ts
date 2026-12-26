import {cardModel,indexWork} from './model.ts'
import {activePairs,conditionKey,isStrong,type Pair,type LinkGroup} from './synergy.ts'
import type {QualityReport} from './quality.ts'
import {capacity,emptyDeck,tally,limitOf,MAIN,type Work,type Deck,type Card,type Catalog,type Color,type Stats} from './cards.ts'
import {fill,type Profile} from './analysis.ts'
import {targetKey} from './constraints.ts'

type Category='指定体系'|'特征'|'同名联动'|'效果联动'|'目标联动'|'费用曲线'
type Topic={category:Category; label:string; cards:Set<Card>; weight:number; sources?:Set<Card>; partners?:Set<Card>;predicate?:string}
export type Plan={
  label:string;category:Category;key:string;palette:Color|'全';mixed:boolean;profile:Profile
  core:Card[];pairs:Pair[];evidence:string[];deck:Deck|null;stats:Stats|null
  quality:QualityReport|null;density:number;capacity:number;starter:number|null;members:Card[];oneColor:number
  common?:{sources:Card[];targets:Card[];condition:string;predicate:string}
}
const styles:Profile[]=['均衡','低费','高费']
const frequent=new Set(['登场时','启动主要','攻击时','退场时','联动','基础','激活','高战力','产能','爆发','换位'])
const friendly:Record<string,string>={抽牌:'抽牌循环',展开:'快速展开',控场:'战线控制',防守:'防守反击',突袭:'突袭连携',抽卡:'抽卡循环',压制:'战力压制',强化:'强化进攻',回收:'弃牌回收',护盾:'护盾防守',支援:'战线支援',充能:'能量加速',检索:'检索展开',狙击:'定点狙击','冲击 1':'冲击进攻'}
const curveLabel={均衡:'均衡展开',低费:'低费快攻',高费:'高费压制'}

export function themes(cards:Card[],groups:Map<Card,LinkGroup[]>){
  const topics=new Map<string,Topic>(),pairs=activePairs(cards,groups)
  const present=new Set(cards)
  function note(category:Category,label:string,c:Card){
    if(!label)return
    const key=category+'·'+label
    if(!topics.has(key))topics.set(key,{category,label,cards:new Set(),weight:0})
    topics.get(key)!.cards.add(c)
  }
  const zoneSet=new Map<string,{sources:Set<Card>;users:Set<Card>}>()
  const tags=new Map<string,string>()
  const patterns=new Map<string,{name:string;sources:Set<Card>;partners:Set<Card>}>()
  for(const c of cards){
    if(c.group)note('指定体系',c.group,c)
    for(const t of c.traits){
      if(!tags.has(targetKey(t)))tags.set(targetKey(t),t)
      note('特征',tags.get(targetKey(t))!,c)
    }
    const m=cardModel(c)
    // A keyword from the index is not an alternative path around negation
    // or targeting checks on imported text. Cues alone do not establish an engine.
    const roles=m.text||m.cues.length?m.roles.filter(t=>!m.cues.length||c.keywords.includes(t)):[...new Set([...c.keywords,...m.roles])]
    for(const k of roles)if(!frequent.has(k))note('效果联动',k,c)
    const ownDiscard=m.operations.some(o=>o.owner==='己方'&&!o.negated&&['结算','代价'].includes(o.phase)&&['弃牌','堆墓'].includes(o.kind))
    for(const tag of c.traits){
      if(!zoneSet.has(tag))zoneSet.set(tag,{sources:new Set(),users:new Set()})
      const z=zoneSet.get(tag)!
      if(ownDiscard)z.sources.add(c)
      if(m.roles.includes('回收')&&m.text)z.users.add(c)
    }
  }
  // A family is a deck-level theme. Broad families do not create invented
  // source -> target links: a shared trait does not guarantee a valid target.
  for(const [tag,z] of zoneSet)if(z.sources.size&&z.users.size&&new Set([...z.sources,...z.users]).size>=3)
    for(const c of [...z.sources,...z.users])note('效果联动',tag+' · 弃牌回收',c)
  for(const c of cards)for(const g of groups.get(c)??[]){
    if(g.truncated||!g.rule)continue
    const targets=g.targets.filter(t=>present.has(t))
    if(!targets.length)continue
    for(const tag of g.rule.traits)if(tags.has(targetKey(tag)))note('特征',tags.get(targetKey(tag))!,c)
    // Group by the whole predicate, independently of source card name. Two
    // unrelated cards with the same attribute alone do not define an engine.
    if(g.kind!=='数值配合'||!isStrong(g)||targets.length>12||!g.rule.tests.length)continue
    const key=conditionKey(g.rule)
    if(!patterns.has(key))patterns.set(key,{name:g.reason,sources:new Set(),partners:new Set()})
    const spec=patterns.get(key)!
    spec.sources.add(c)
    targets.forEach(t=>spec.partners.add(t))
  }
  for(const [predicate,{name,sources,partners}] of patterns){
    if(sources.size<2)continue
    const members=new Set([...sources,...partners])
    if(members.size<3)continue
    const label=name.replace(/^己方/,'').replace(/ · 角色 · /,' · ')
    topics.set('共享目标·'+predicate,{category:'目标联动',label,cards:members,sources,partners,predicate,weight:0})
  }
  const anchors=new Map<string,Set<Card>>()
  const edges=new Map<Card,Set<Card>>()
  for(const {from,to,group} of pairs){
    if(!edges.has(from))edges.set(from,new Set())
    edges.get(from)!.add(to)
    if(!isStrong(group))continue
    if(['点名配合','同名候选','突袭点名'].includes(group.kind)){
      const key=to.name+'联动'
      if(!anchors.has(key))anchors.set(key,new Set())
      const a=anchors.get(key)!
      a.add(from);a.add(to)
    }else if(group.targets.length<=8&&group.targets.length>=2){
      note('目标联动',from.name+' · '+group.kind,from)
      note('目标联动',from.name+' · '+group.kind,to)
    }
  }
  for(const [name,cards] of anchors)for(const c of cards)note('同名联动',name,c)
  const results:Topic[]=[]
  for(const t of topics.values()){
    const count=t.cards.size
    if(t.category!=='指定体系'&&count<(t.category==='效果联动'?3:2))continue
    const ratio=count/cards.length
    const w={'指定体系':42,'特征':16,'同名联动':11,'目标联动':12,'效果联动':9,'费用曲线':0}
    const sources=[...t.cards].filter(c=>[...(edges.get(c)??[])].some(to=>t.cards.has(to))).length
    const typeCount=new Set([...t.cards].map(c=>Math.min(5,c.cost))).size
    t.weight=w[t.category]+Math.min(12,count*.72)+typeCount+Math.min(8,sources*1.6)
      - (ratio>.93&&topics.size>4&&t.category==='特征'?4:0)
      +(t.sources?12:0)
    results.push(t)
  }
  results.sort((a,b)=>b.weight-a.weight||a.label.localeCompare(b.label))
  return {results,pairs}
}
function pickProfile(t:Topic,fallback:Profile):Profile{
  if(t.category==='费用曲线')return (styles.find(x=>curveLabel[x]===t.label)??fallback)
  const avg=[...t.cards].reduce((a,c)=>a+c.cost,0)/t.cards.size
  return avg<1.5?'低费':avg>3.7?'高费':fallback
}
function mkDeckName(palette:Color|'全',label:string){return ((palette==='全'?'':palette+' · ')+label).slice(0,38)}
function overlap(a:Deck,b:Deck){return Object.keys(a.cards).reduce((s,k)=>s+Math.min(a.cards[k],b.cards[k]||0),0)}
function topicEqual(a:Topic,b:Topic){
  let n=0
  for(const c of a.cards)if(b.cards.has(c))n++
  return n/Math.max(a.cards.size,b.cards.size)>.8
}
function baseTopic(cs:Card[],profile:Profile):Topic{
  return {category:'费用曲线',label:curveLabel[profile],weight:0,cards:new Set(cs.filter(c=>profile==='低费'?c.cost<=2:profile==='高费'?c.cost>=4:c.cost>=2&&c.cost<=4))}
}
export function analyze(db:Catalog,work:Work,format:Deck['format']='asia',preferred?:Profile){
  const all=work.cards.filter(c=>limitOf(c,format)>0)
  const max=capacity(all,format)
  const colors=work.colors.length?[...work.colors].filter(col=>all.some(c=>c.color===col)):[]
  const sets:(Color|'全')[]=colors.length?colors:['全']
  const groups=indexWork(work).groups
  const subsets=sets.map(palette=>{
    const cs=all.filter(c=>palette==='全'||c.color===palette||c.color==='全')
    const {results,pairs}=themes(cs,groups)
    const good:Topic[]=[]
    for(const t of results)if(good.length<5&&good.every(o=>!topicEqual(o,t)))good.push(t)
    const shared=results.find(t=>t.sources&&good.every(o=>!topicEqual(o,t)))
    if(shared&&good.every(t=>t.category!=='指定体系'))good.splice(1,0,shared)
    const requested=good.filter(t=>t.category==='指定体系')
    const sequence=[...requested,...good.filter(t=>!requested.includes(t)).slice(0,1)]
    for(const t of [...good.filter(t=>t.sources),...good])if(!sequence.includes(t)&&sequence.length<5)sequence.push(t)
    good.splice(0,good.length,...sequence)
    for(const profile of styles)good.push(baseTopic(cs,profile))
    return {palette,cs,good,pairs,oneColor:capacity(cs,format)}
  }).sort((a,b)=>b.oneColor-a.oneColor)
  const plans:Plan[]=[]
  if(!all.length)return plans
  const goal=Math.min(12,Math.max(3,subsets.reduce((sum,x)=>sum+Math.max(2,x.good.filter(t=>t.category==='指定体系').length),0)))
  // First build one profile per color, then find distinct secondary themes.
  for(let i=0;i<8&&plans.length<goal;i++){
    for(const {palette,cs,good,pairs,oneColor} of subsets){
      const t=good[i]
      if(!t||plans.length>=goal)continue
      if(i>0 && (!max||max<MAIN||cs.length<5))continue
      if(i>1 && subsets.length>1&&t.category==='同名联动'&&t.cards.size<=2)continue
      const profile=preferred??pickProfile(t,styles[i%styles.length])
      const label=t.category==='效果联动'?friendly[t.label]||(t.label.includes(' · ')?t.label:t.label+'联动'):t.label
      const mixed=oneColor<MAIN&&max>=MAIN
      const color=palette==='全'?'蓝':palette
      const focus=new Map<string,number>()
      const rank=new Map<string,number>()
      for(const c of t.cards){
        focus.set(c.id,t.category==='指定体系'?6:t.category==='费用曲线'?1.2:t.category==='同名联动'?7:t.sources?5:3.45)
        rank.set(c.id,(c.keywords.length+1)*.45+Math.min(5,c.cost)*.2+(c.trigger?1:0))
      }
      const coreTraits=new Set(Array.from(t.cards).flatMap(c=>c.traits))
      const feedsDiscard=Array.from(t.cards).some(c=>cardModel(c).operations.some(o=>o.owner==='己方'&&!o.negated&&['结算','代价'].includes(o.phase)&&['弃牌','堆墓'].includes(o.kind)))
      for(const c of cs){
        const m=cardModel(c)
        const shares=c.traits.some(tag=>coreTraits.has(tag))
        let bonus=0
        if(m.roles.includes('检索')&&groups.get(c)?.some(g=>!g.truncated&&g.targets.some(to=>t.cards.has(to))))bonus+=2.2
        if(shares&&m.roles.includes('回收')&&feedsDiscard)bonus+=1.15
        if(shares&&m.roles.includes('抽牌')&&c.cost<=2)bonus+=.7
        if(shares&&m.roles.includes('展开')&&groups.get(c)?.some(g=>isStrong(g)&&g.targets.some(to=>t.cards.has(to))))bonus+=.65
        if(bonus)focus.set(c.id,(focus.get(c.id)??0)+bonus)
      }
      const awards=new Map<Card,number>()
      for(const p of pairs){
        if(!t.cards.has(p.from)&&!t.cards.has(p.to))continue
        for(const c of [p.from,p.to]){
          const current=awards.get(c)??0
          const add=Math.min(3-current,(isStrong(p.group)?1.55:.6)/Math.sqrt(Math.max(1,p.group.targets.length)))
          if(add<=0)continue
          awards.set(c,current+add)
          focus.set(c.id,Math.min(9,(focus.get(c.id)||0)+add))
          rank.set(c.id,(rank.get(c.id)||0)+add)
        }
      }
      const start=emptyDeck(work,mkDeckName(palette,label),format)
      const built=max>=MAIN?fill(db,start,color,profile,{focus,mixed,members:t.cards,pairs}):null
      const deck=built?.deck??null,stats=built?.stats??null
      if(deck&&plans.some(p=>p.deck&&overlap(p.deck,deck)>47&&p.palette===palette&&t.category!=='指定体系'))continue
      const included=(c:Card)=>!deck||!!deck.cards[c.id]
      const density=Array.from(t.cards).reduce((s,c)=>s+(deck?.cards[c.id]??0),0)
      const links=pairs.filter(p=>included(p.from)&&included(p.to)&&(t.cards.has(p.to)||t.cards.has(p.from)))
        .sort((a,b)=>Number(!!t.sources?.has(b.from)&&!!t.partners?.has(b.to))-Number(!!t.sources?.has(a.from)&&!!t.partners?.has(a.to)))
      if(deck&&t.sources&&!links.some(l=>t.sources?.has(l.from)&&t.partners?.has(l.to)))continue
      const core=[...t.cards].filter(included).sort((a,b)=>(rank.get(b.id)!+(deck?.cards[b.id]??0))-(rank.get(a.id)!+(deck?.cards[a.id]??0))).slice(0,4)
      const evidence=[
        t.category==='费用曲线'?'依据费用曲线筛选 '+t.cards.size+' 种核心候选':'卡池中有 '+t.cards.size+' 种牌匹配「'+t.label+'」'+t.category,
        ...(t.sources&&t.partners?[t.sources.size+' 种牌具备相同目标要求，当前颜色有 '+t.partners.size+' 种候选。']:[]),
        ...(links.length?[links[0].from.name+'（'+links[0].from.cost+' 费）与 '+links[0].to.name+'（'+links[0].to.cost+' 费） · '+links[0].keyword]:[]),
        ...(built?['选进 '+density+' 张体系牌，搭配 '+built.quality.after.starters+' 张主色或通用零费产能牌']:[]),
        ...(mixed?['单色最多 '+oneColor+' 张，已用同作品的其他颜色补齐，请检查产能']:[]),
      ]
      const common=t.sources&&t.partners?{sources:[...t.sources],targets:[...t.partners],condition:t.label,predicate:t.predicate!}:undefined
      plans.push({quality:built?.quality??null,common,label,category:t.category,palette,mixed,profile,deck,stats,density,core,evidence,pairs:links,capacity:max,oneColor,
        key:work.id+'·'+palette+'·'+i+'·'+label,members:[...t.cards],starter:built?.quality.after.opening??null})
    }
  }
  return plans
}
const cache=new WeakMap<Work,Map<string,Plan[]>>()
export function plansFor(db:Catalog,work:Work,format:Deck['format']='asia',profile?:Profile){
  if(!cache.has(work))cache.set(work,new Map())
  const stored=cache.get(work)!,key=format+'·'+profile
  if(!stored.has(key))stored.set(key,analyze(db,work,format,profile))
  return stored.get(key)!
}
export function playable(db:Catalog,deck:Deck){
  const stats=tally(db,deck)
  if(stats.total===MAIN)return deck
  return null
}
