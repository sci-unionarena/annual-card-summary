import {
  MAIN,blockReason,change,displayId,limitOf,tally,validate,
  type Card,type Catalog,type Deck,
} from './cards.ts'
import {PROFILES} from './analysis.ts'
import {exactDraw,exactPanel,mainGroups,type Groups} from './exact.ts'
import type {Plan} from './engines.ts'

export type LastPanel=ReturnType<typeof exactPanel>
type Context=Pick<Plan,'profile'|'palette'|'core'|'members'|'pairs'>
const routes=['自选目标','零费产能','原配数量','体系搭档','费用曲线','触发牌','其他选择'] as const
type Route=typeof routes[number]
export type LastChoice={card:Card;route:Route;reason:string;offColor:boolean;after:LastPanel}
type Report={pool:number;legal:number;blocked:string;before:LastPanel;options:LastChoice[]}
type Candidate={card:Card;score:number;hits:bigint;offColor:boolean}
const count=3

// All candidates in a route share an objective. For A/B, compare exact
// favorable counts with the same denominator before using structural ties.
function ahead(a:Candidate,b:Candidate){
  if(a.hits!==b.hits)return a.hits>b.hits
  if(a.score!==b.score)return a.score>b.score
  return a.card.id<b.card.id
}
function keep(list:Candidate[],c:Candidate){
  let i=0
  while(i<list.length&&!ahead(c,list[i]))i++
  if(i>=count)return
  list.splice(i,0,c)
  if(list.length>count)list.pop()
}

/** Compare legal one-card completions, without spending a full deck analysis
 * or a probability calculation on every entry in an imported card pool. */
export function lastCardOptions(db:Catalog,deck:Deck,base:Deck,groups:Groups,p:Context):Report|null{
  const stats=tally(db,deck)
  if(stats.total!==MAIN-1)return null
  const work=db.titles.get(deck.series)
  const g=mainGroups(db,groups)
  const before=exactPanel(db,deck,g)
  const result:Report={pool:work?.cards.length??0,legal:0,blocked:'',before,options:[]}
  if(!work||validate(db,deck).length){
    result.blocked='先修正现有牌表的构筑问题，再选择最后一张。'
    return result
  }
  const a=new Set(g.a),b=new Set(g.b)
  // Even a group that currently holds zero copies can become attainable.
  // A 25-card draw with a redraw is also calculable at 50, but not at 49.
  const hits=(plusA:number,plusB:number)=>exactDraw(MAIN,before.a+plusA,before.b+plusB,g.draw,
    a.size?g.minA:0,b.size?g.minB:0,g.retry)?.favorable??0n
  const plain=a.size||b.size?hits(0,0):0n
  const gainA=a.size?hits(1,0)-plain:0n
  const gainB=b.size?hits(0,1)-plain:0n
  const curve=PROFILES[p.profile],core=new Set(p.core.map(c=>c.id)),members=new Set(p.members.map(c=>c.id))
  const gaps=curve.map((n,i)=>n-stats.powers[i])
  const reduced=new Set(base.series===deck.series?Object.keys(base.cards).filter(id=>base.cards[id]>(deck.cards[id]??0)):[])
  const partner=new Map<string,string>()
  for(const {from,to,group} of p.pairs){
    if(group.truncated||from.id===to.id)continue
    if(deck.cards[from.id]&&!partner.has(to.id))partner.set(to.id,displayId(from)+' · '+group.kind)
    if(deck.cards[to.id]&&!partner.has(from.id))partner.set(from.id,displayId(to)+' · '+group.kind)
  }
  const lists=new Map<Route,Candidate[]>(routes.map(r=>[r,[]]))
  for(const card of work.cards){
    if(card.kind==='AP'||blockReason(deck,stats,card))continue
    result.legal++
    const id=card.id,bin=Math.min(7,card.cost)
    const offColor=p.palette!=='全'&&card.color!=='全'&&card.color!==p.palette
    const start=card.cost===0&&card.ap===1&&card.kind!=='事件'&&card.gen>0
    const gap=gaps[bin]
    const gain=a.has(id)?gainA:b.has(id)?gainB:0n
    const restore=reduced.has(id),linked=partner.has(id)
    // These weights only break ties between cards serving the same purpose.
    // The visible odds come from exactPanel, independently of this heuristic.
    const score=(offColor?-32:0)+(core.has(id)?5:members.has(id)?2:0)+(linked?3:0)
      +(restore?3:0)+(deck.cards[id]?1:0)+(start?3:0)+(card.trigger?2:0)+Math.max(-2,Math.min(4,gap))
    const c={card,score,offColor,hits:0n}
    if(gain>0n)keep(lists.get('自选目标')!,{...c,hits:gain})
    if(start)keep(lists.get('零费产能')!,c)
    if(restore)keep(lists.get('原配数量')!,c)
    if(linked)keep(lists.get('体系搭档')!,c)
    if(gap>0)keep(lists.get('费用曲线')!,c)
    if(card.trigger)keep(lists.get('触发牌')!,c)
    keep(lists.get('其他选择')!,c)
  }

  function reason(route:Route,c:Card,after:LastPanel){
    const id=c.id,bin=Math.min(7,c.cost)
    switch(route){
      case '自选目标':return a.has(id)?'A 组 '+before.a+' → '+after.a+' 张，要求至少 '+g.minA+' 张。'
        :'B 组 '+before.b+' → '+after.b+' 张，要求至少 '+g.minB+' 张。'
      case '零费产能':return '消耗 1 AP，零费产能牌 '+before.zero+' → '+after.zero+' 张。'
      case '原配数量':return '原方案放了 '+base.cards[id]+' 张，'+((deck.cards[id]??0)+1===base.cards[id]?'补回原配数量。':'补回其中一张。')
      case '体系搭档':return '方案内搭档候选 '+partner.get(id)+'。'
      case '费用曲线':return (bin===7?'7 费及以上':bin+' 费')+'已有 '+stats.powers[bin]+' 张，'+p.profile+'曲线参考 '+curve[bin]+' 张。'
      case '触发牌':return c.trigger+' 触发，触发牌 '+before.hit+' → '+after.hit+' 张。'
      case '其他选择':return '消耗 '+c.ap+' AP，'+(c.bp?c.bp+' BP，':'')+'同号上限 '+limitOf(c,deck.format)+' 张。'
    }
  }
  const chosen=new Set<string>()
  const pick=(route:Route,allowOff:boolean)=>{
    if(chosen.size>=count)return
    for(const {card,offColor} of lists.get(route)!){
      if(chosen.has(card.id)||offColor&&!allowOff)continue
      const next=change(deck,card,1)
      if(validate(db,next,true).length)continue
      const after=exactPanel(db,next,g)
      result.options.push({card,route,after,offColor,reason:reason(route,card,after)})
      chosen.add(card.id)
      return
    }
  }
  // Prefer distinct reasons and the plan's color. A specifically chosen
  // target may be off color. Surface that trade-off instead of hiding it.
  for(const route of routes)pick(route,route==='自选目标'||route==='原配数量')
  for(const route of routes)if(!result.options.some(o=>o.route===route))pick(route,true)
  for(let i=0;i<count;i++)pick('其他选择',true)
  if(!chosen.size)result.blocked='当前卡池没有可补入的主卡。请核对持有量、同号上限和触发限制。'
  return result
}
