import {splitTrigger} from './semantics.ts'
import {displayId,type Card,type Work} from './cards.ts'
import type {EffectModel} from './model.ts'
import {targetKey,qualifies,type TargetRule} from './constraints.ts'
import {evidenceFor} from './evidence.ts'

export type LinkGroup={
  source:Card
  kind:'突袭点名'|'同名候选'|'点名配合'|'特征配合'|'数值配合'
  fragment:string
  reason:string
  targets:Card[]
  score:number
  rule?:TargetRule
  truncated?:boolean
}
type Lookup=Map<string,Card[]>
type Indexes={byName:Lookup;byTrait:Lookup}
const distinct=<T>(arr:T[])=>[...new Set(arr)]
const names=(pool:Lookup,keys:string[])=>distinct(keys.flatMap(n=>pool.get(targetKey(n))||[]))
// A textual raid base overrides any inferred same-name base. Alternatives
// belong to one target set; adding odds for each alternative double-counts.
const raidPattern=/(?:突[袭襲]|レイド|raid)\s*[:：]?\s*((?:[〈《「『“<][^〉》」』”>。]{1,65}[〉》」』”>](?:\s*(?:或(?:者)?|、|\/|或是)\s*)?)+)/i
export function raidNames(c:Card):string[]{
  const text=splitTrigger(c.effect||'').body
  const named=text.normalize('NFKC').match(raidPattern)
  if(named&&/(?:不是|无须|不能|无法|禁止|不允许|不得|不具备|对手|敌方|对方)[^，,。；;]{0,10}$/.test(text.slice(0,named.index)))return []
  if(!named&&(!c.keywords.includes('突袭')||/突[袭襲]\s*[:：]?\s*[〈《「『“<]/.test(text)))return []
  const keys=named?Array.from(named[1].matchAll(/[〈《「『“<]([^〉》」』”>]+)[〉》」』”>]/g),v=>v[1]):[c.name]
  if(!keys.length||c.kind!=='角色')return []
  return keys
}
function raid(c:Card,m:EffectModel,byName:Lookup):LinkGroup|null{
  const keys=raidNames(c)
  if(!keys.length)return null
  const named=m.text.normalize('NFKC').match(raidPattern)
  const targets=names(byName,keys).filter(t=>t!==c&&t.kind==='角色'&&t.cost<c.cost)
  return {source:c,kind:named?'突袭点名':'同名候选',score:named?5:3,fragment:named?.[0]||'突袭',targets,
    reason:'低费角色 '+keys.map(k=>'〈'+k+'〉').join(' 或 ')}
}
function alternatives(w:Work,idx:Indexes,r:TargetRule){
  if(r.names.length&&!r.containsName)return {pool:names(idx.byName,r.names),truncated:false}
  if(r.traits.length)return {pool:names(idx.byTrait,r.traits),truncated:false}
  // Bound work for huge imports without promoting an arbitrary partial match.
  return {pool:w.cards.length<=1500?w.cards:[],truncated:w.cards.length>1500}
}
export function collectLinks(w:Work,c:Card,m:EffectModel,idx:Indexes):LinkGroup[]{
  const groups:LinkGroup[]=[]
  const verified=evidenceFor(c)
  if(verified){
    const declared=verified.raid
    if(declared?.status==='exact'){
      const ids=new Set(declared.targets)
      const targets=w.cards.filter(t=>t.kind==='角色'&&t!==c&&ids.has(displayId(t))&&t.cost<c.cost)
      const original=verified.raidComparison?.jp.effect||verified.detail.effect
      const fragment=original.split(' / ').find(s=>/【(?:レイド|突襲|突袭)】/.test(s))||original
      groups.push({source:c,kind:'突袭点名',reason:'低费角色 '+declared.labels.join(' 或 '),score:5,fragment,targets})
    }
  }else{
    const base=raid(c,m,idx.byName)
    if(base)groups.push(base)
  }
  for(const r of m.rules){
    if(!r.candidate||r.owner!=='己方'||r.specificity<1)continue
    if(/(?:突[袭襲]|レイド|raid)\s*[:：]?\s*[〈《「『“<]/i.test(r.fragment)&&!r.tests.length)continue
    if(/(?:卡名|名称)(?:视为|变为|当作)|每回合(?:限用|只能|限发动)|共用此效果/.test(r.fragment))continue
    const {pool,truncated}=alternatives(w,idx,r)
    const assumedKind=!r.kind&&r.names.length>0&&!r.traits.length&&!r.tests.length
    // Never use free substring hits, an enemy's name, a tag in an exclusion
    // or just one of several predicates to create a positive link.
    const hits:Card[]=[]
    let limit=truncated
    for(const t of pool){
      if(t===c||!qualifies(t,r))continue
      if(assumedKind&&t.kind!=='角色'&&/己方场上|己方前线/.test(r.fragment)&&t.kind==='事件')continue
      if(hits.length>=256){limit=true;break}
      hits.push(t)
    }
    const kind=r.names.length?'点名配合':r.traits.length?'特征配合':'数值配合'
    if(groups.some(g=>g.kind===kind&&g.fragment===r.fragment&&g.reason===r.show))continue
    groups.push({source:c,kind,rule:r,fragment:r.fragment,reason:r.show,targets:hits,truncated:limit,
      score:kind==='点名配合'?5:r.specificity>=2?4.5:kind==='特征配合'?3:2})
  }
  for(const group of groups)group.targets.sort((a,b)=>
    Number(a.color!==c.color)-Number(b.color!==c.color)||a.cost-b.cost||a.ap-b.ap||displayId(a).localeCompare(displayId(b)))
  return groups.sort((a,b)=>b.score-a.score||a.targets.length-b.targets.length)
}
export const isStrong=(group:LinkGroup)=>!group.truncated&&group.targets.length>0&&(
  group.kind==='同名候选'||group.kind==='突袭点名'||group.kind==='点名配合'||(group.rule?.specificity??0)>=2
)
export type Pair={from:Card;to:Card;keyword:string;group:LinkGroup}
export function activePairs(cards:Card[],groups:Map<Card,LinkGroup[]>){
  const present=new Set(cards)
  const pairs:Pair[]=[]
  for(const c of cards){
    const seen=new Set<Card>()
    for(const g of groups.get(c)??[]){
      if(g.truncated||!g.targets.length)continue
      const ts=g.targets.filter(t=>present.has(t))
      if(ts.length>(isStrong(g)?12:5))continue
      for(const t of ts){
        if(seen.has(t))continue
        seen.add(t)
        pairs.push({from:c,to:t,keyword:g.kind+' · '+g.reason,group:g})
      }
    }
  }
  return pairs
}

// Normalize predicate fields for matching, without rewriting the player's text.
export function conditionKey(r:TargetRule){
  const ordered=(keys:string[])=>[...new Set(keys.map(targetKey))].sort()
  return JSON.stringify([r.owner,r.zone,r.kind,r.color,!!r.containsName,
    [...new Set(r.tests.map(t=>t.stat+t.op+t.n))].sort(),
    ordered(r.names),ordered(r.traits),ordered(r.skills),ordered(r.excludedColors),
    ordered(r.excludedNames),ordered(r.excludedTraits)])
}
