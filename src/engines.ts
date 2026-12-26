import {cardModel} from './model.ts'
import {qualifies} from './constraints.ts'
import {capacity,emptyDeck,tally,limitOf,clean,MAIN,type Work,type Deck,type Card,type Catalog,type Color,type Stats} from './cards.ts'
import {fill,type Profile,probability} from './analysis.ts'

type Category='指定体系'|'特征'|'同名联动'|'效果联动'|'费用曲线'
type Topic={category:Category; label:string; cards:Set<Card>; weight:number}
type Pair={from:Card;to:Card;keyword:string}
export type Plan={
  label:string;category:Category;key:string;palette:Color|'全';mixed:boolean;profile:Profile
  core:Card[];pairs:Pair[];evidence:string[];deck:Deck|null;stats:Stats|null
  density:number;capacity:number;starter:number|null;members:Card[];oneColor:number
}
const styles:Profile[]=['均衡','低费','高费']
const frequent=new Set(['登场时','启动主要','攻击时','退场时','联动','基础','激活','高战力','产能','爆发','换位'])
const friendly:Record<string,string>={抽牌:'抽牌循环',展开:'快速展开',控场:'战线控制',防守:'防守反击',突袭:'突袭连携',抽卡:'抽卡循环',压制:'战力压制',强化:'强化进攻',回收:'弃牌回收',护盾:'护盾防守',支援:'战线支援',充能:'能量加速',检索:'检索展开',狙击:'定点狙击','冲击 1':'冲击进攻'}
const curveLabel={均衡:'均衡展开',低费:'低费快攻',高费:'高费压制'}

function themes(cards:Card[]){
  const topics=new Map<string,Topic>(),linkByName=new Map<string,Card[]>(),pairs:Pair[]=[]
  function note(category:Category,label:string,c:Card){
    if(!label)return
    const key=category+'·'+label
    if(!topics.has(key))topics.set(key,{category,label,cards:new Set(),weight:0})
    topics.get(key)!.cards.add(c)
  }
  for(const c of cards){
    if(c.group)note('指定体系',c.group,c)
    for(const t of c.traits)note('特征',t,c)
    for(const k of new Set([...c.keywords,...cardModel(c).roles]))if(!frequent.has(k))note('效果联动',k,c)
    const name=clean(c.name)
    if(!linkByName.has(name))linkByName.set(name,[])
    linkByName.get(name)!.push(c)
  }
  // Link cards by explicit names in the text, referenced traits and cheaper
  // versions of a raid target. No external embedding or network inference.
  const names=[...linkByName.keys()].filter(x=>x.length>1)
  for(const c of cards){
    const connect=(name:string,reason:string)=>{
      const target=linkByName.get(name)?.filter(t=>t!==c&&t.kind==='角色'&&(name!==clean(c.name)||t.cost<c.cost)).sort((a,b)=>a.cost-b.cost)[0]
      if(!target||pairs.some(p=>p.from===c&&p.to===target))return
      pairs.push({from:c,to:target,keyword:reason})
      const label=target.name+'联动'
      note('同名联动',label,c);note('同名联动',label,target)
    }
    if(c.keywords.includes('突袭'))connect(clean(c.name),'同名突袭')
    if(c.effect){
      const m=cardModel(c)
      for(const tag of m.traits)if(topics.has('特征·'+tag))note('特征',tag,c)
      if(cards.length<=750)for(const r of m.rules)if(r.candidate&&r.tests.length>=2){
        const matches=cards.filter(t=>t!==c&&qualifies(t,r))
        if(matches.length<=10)for(const t of matches)if(!pairs.some(p=>p.from===c&&p.to===t))pairs.push({from:c,to:t,keyword:'目标要求 · '+r.show})
      }
      const normalized=clean(c.effect)
      for(const [,tag] of c.effect.matchAll(/[〈《「【“『<]([^〉》」】”』>]{1,60})[〉》」】”』>]/g)){
        const trait=tag.replace(/^(?:特征|特徵|特徴)[：: ]*/,'')
        connect(clean(tag),'点名配合')
        if(topics.has('特征·'+trait))note('特征',trait,c)
      }
      if(names.length<=450)for(const n of names)if(n!==clean(c.name)&&normalized.includes(n))connect(n,'点名配合')
    }
  }
  const results:Topic[]=[]
  for(const t of topics.values()){
    const count=t.cards.size
    if(t.category!=='指定体系'&&count<(t.category==='效果联动'?3:2))continue
    const ratio=count/cards.length
    const w={'指定体系':35,'特征':16,'同名联动':8,'效果联动':9,'费用曲线':0}
    const cues=pairs.filter(p=>t.cards.has(p.from)&&t.cards.has(p.to)).length
    const typeCount=new Set([...t.cards].map(c=>Math.min(5,c.cost))).size
    t.weight=w[t.category]+Math.min(12,count*.72)+typeCount+Math.min(4,cues*.8)
      - (ratio>.93&&topics.size>4&&t.category==='特征'?4:0)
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
  const subsets=sets.map(palette=>{
    const cs=all.filter(c=>palette==='全'||c.color===palette||c.color==='全')
    const {results,pairs}=themes(cs)
    const good:Topic[]=[]
    for(const t of results)if(good.length<5&&good.every(o=>!topicEqual(o,t)))good.push(t)
    for(const profile of styles)good.push(baseTopic(cs,profile))
    return {palette,cs,good,pairs,oneColor:capacity(cs,format)}
  }).sort((a,b)=>b.oneColor-a.oneColor)
  const plans:Plan[]=[]
  if(!all.length)return plans
  const goal=Math.min(12,Math.max(3,subsets.length*2,subsets.reduce((s,x)=>s+x.good.filter(t=>t.category==='指定体系').length,0)))
  // First build one profile per color, then find distinct secondary themes.
  for(let i=0;i<8&&plans.length<goal;i++){
    for(const {palette,cs,good,pairs,oneColor} of subsets){
      const t=good[i]
      if(!t||plans.length>=goal)continue
      if(i>0 && (!max||max<MAIN||cs.length<5))continue
      if(i>1 && subsets.length>1&&t.category==='同名联动'&&t.cards.size<=2)continue
      const profile=preferred??pickProfile(t,styles[i%styles.length])
      const label=t.category==='效果联动'?friendly[t.label]||t.label+'联动':t.label
      const mixed=oneColor<MAIN&&max>=MAIN
      const color=palette==='全'?'蓝':palette
      const focus=new Map<string,number>()
      const rank=new Map<string,number>()
      for(const c of t.cards){
        focus.set(c.id,t.category==='指定体系'?6:t.category==='费用曲线'?1.2:t.category==='同名联动'?7:3.45)
        rank.set(c.id,(c.keywords.length+1)*.45+Math.min(5,c.cost)*.2+(c.trigger?1:0))
      }
      const coreTraits=new Set(Array.from(t.cards).flatMap(c=>c.traits))
      const coreRoles=new Set(Array.from(t.cards).flatMap(c=>cardModel(c).roles))
      for(const c of cs){
        const m=cardModel(c)
        const shares=c.traits.some(tag=>coreTraits.has(tag))
        let bonus=0
        if(m.roles.includes('检索')&&m.traits.some(tag=>coreTraits.has(tag)))bonus+=2.2
        if(shares&&m.roles.includes('回收')&&(coreRoles.has('弃牌')||coreRoles.has('堆墓')))bonus+=1.15
        if(shares&&m.roles.includes('抽牌')&&c.cost<=2)bonus+=.7
        if(shares&&m.roles.includes('展开')&&m.rules.some(r=>r.candidate&&r.tests.length>=2))bonus+=.65
        if(bonus)focus.set(c.id,(focus.get(c.id)??0)+bonus)
      }
      for(const p of pairs){
        if(!t.cards.has(p.from)&&!t.cards.has(p.to))continue
        for(const c of [p.from,p.to]){
          focus.set(c.id,Math.min(9,(focus.get(c.id)||0)+1.55))
          rank.set(c.id,(rank.get(c.id)||0)+2)
        }
      }
      const start=emptyDeck(work,mkDeckName(palette,label),format)
      const built=max>=MAIN?fill(db,start,color,profile,{focus,mixed}):null
      const deck=built?.deck??null,stats=built?.stats??null
      if(deck&&plans.some(p=>p.deck&&overlap(p.deck,deck)>47&&p.palette===palette&&t.category!=='指定体系'))continue
      const included=(c:Card)=>!deck||!!deck.cards[c.id]
      const density=Array.from(t.cards).reduce((s,c)=>s+(deck?.cards[c.id]??0),0)
      const links=pairs.filter(p=>included(p.from)&&included(p.to)&&(t.cards.has(p.to)||t.cards.has(p.from)))
      const core=[...t.cards].filter(included).sort((a,b)=>(rank.get(b.id)!+(deck?.cards[b.id]??0))-(rank.get(a.id)!+(deck?.cards[a.id]??0))).slice(0,4)
      const evidence=[
        t.category==='费用曲线'?'依据费用曲线筛选 '+t.cards.size+' 种核心候选':'卡池中有 '+t.cards.size+' 种牌匹配「'+t.label+'」'+t.category,
        ...(links.length?[links[0].from.name+'（'+links[0].from.cost+' 费）与 '+links[0].to.name+'（'+links[0].to.cost+' 费） · '+links[0].keyword]:[]),
        ...(stats?['选进 '+density+' 张体系牌，搭配 '+stats.producers+' 张零费产能牌']:[]),
        ...(mixed?['单色最多 '+oneColor+' 张，已用同作品的其他颜色补齐，请检查产能']:[]),
      ]
      plans.push({label,category:t.category,palette,mixed,profile,deck,stats,density,core,evidence,pairs:links,capacity:max,oneColor,
        key:work.id+'·'+palette+'·'+i+'·'+label,members:[...t.cards],starter:stats?probability(stats.total,stats.producers):null})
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
