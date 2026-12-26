import {cardModel} from './model.ts'
import type {LinkGroup} from './synergy.ts'
import type {Card} from './cards.ts'
import {norm} from './semantics.ts'

export type Chain={
  kind:'检索后展开'|'弃牌后回收'|'回手再利用'
  from:Card;use:Card;choices:Card[];via:string;need:string;note:string
}
// Static, directed routes. All joins use the actual intersection of eligible
// card numbers. These are hypotheses to test, not assertions about a game state.
export function routes(cards:Card[],groups:Map<Card,LinkGroup[]>){
  const live=new Set(cards)
  const hasText=cards.filter(c=>!!c.effect)
  const fromDeck:LinkGroup[]=[],fromHand:LinkGroup[]=[],fromDiscard:LinkGroup[]=[],costs:{card:Card;line:string}[]=[]
  const lines:Chain[]=[]
  const seen=new Set<string>()
  function add(item:Chain){
    if(item.from===item.use||lines.length>=2500)return
    if(item.from.color!=='全'&&item.use.color!=='全'&&item.from.color!==item.use.color)return
    const key=[item.kind,item.from.id,item.use.id,item.via,item.need].join('\t')
    if(seen.has(key))return
    const palette=item.from.color==='全'?item.use.color:item.from.color
    const choices=item.choices.filter(c=>live.has(c)&&c!==item.from&&c!==item.use&&(palette==='全'||c.color==='全'||c.color===palette))
    if(item.kind!=='回手再利用'&&!choices.length)return
    seen.add(key);lines.push({...item,choices})
  }
  for(const c of hasText){
    const m=cardModel(c)
    const put=m.operations.find(x=>x.kind==='弃牌'&&x.owner==='己方'&&!x.negated&&
      (x.phase==='结算'||x.phase==='代价')&&/(?:手牌|手中)/.test(norm(x.text))&&
      !/[〈《「［【]|随机|任意对手|(?:费用|能量|AP|BP|角色|事件|场地|特征|指定|触发|颜色|[绿蓝黄红紫]色)/i.test(norm(x.text))&&
      /(?:将|把|弃置|丢弃|舍弃|弃掉|弃)\s*(?:己方|自己)?\s*(?:1|一)\s*张手牌/.test(norm(x.text)))
    if(put)costs.push({card:c,line:put.text})
    for(const g of groups.get(c)??[]){
      if(!g.rule||!g.targets.length||g.truncated)continue
      const z=g.rule.zone
      if(z==='牌库'&&/加入手牌|加到手牌|加至手牌/.test(g.fragment))fromDeck.push(g)
      if(z==='手牌'&&/登场|出场/.test(g.fragment))fromHand.push(g)
      if(z.includes('场外')&&/加入手牌|回收|收回手牌|回到手牌|登场/.test(g.fragment))fromDiscard.push(g)
      if(['场上','前线','能量线'].includes(z)&&/(?:返回|收回|回到|退回)手牌/.test(g.fragment)){
        for(const t of g.targets){
          if(!live.has(t))continue
          const response=cardModel(t).clauses.find(x=>/(?:自身|本卡|此卡|这张牌)(?:从场上)?(?:返回|收回|回到|退回)手牌时/.test(norm(x.text)))
          if(response)add({kind:'回手再利用',from:c,use:t,choices:[],via:g.fragment,need:response.text,
            note:'核对回合、卡名和次数限制。返回手牌与再次使用分两步。'})
        }
      }
    }
  }
  // A posting list avoids scanning the Cartesian product of all search
  // effects and deployment effects in an uploaded catalogue.
  const suppliers=new Map<Card,LinkGroup[]>()
  for(const g of fromDeck)for(const t of g.targets)if(live.has(t)){
    if(!suppliers.has(t))suppliers.set(t,[])
    suppliers.get(t)!.push(g)
  }
  for(const h of fromHand){
    if(lines.length>=2500)break
    const common=new Map<LinkGroup,Card[]>()
    for(const t of h.targets)for(const d of suppliers.get(t)??[]){
      if(d.source===h.source)continue
      if(!common.has(d))common.set(d,[])
      common.get(d)!.push(t)
    }
    for(const [g,choices] of common)add({kind:'检索后展开',from:g.source,use:h.source,choices,via:g.fragment,need:h.fragment,
      note:'同一张目标既能入手，又符合手牌展开要求。需另核对检索是否命中、支付和使用顺序。'})
  }
  for(const g of fromDiscard){
    if(lines.length>=2500)break
    for(const d of costs){
      if(lines.length>=2500)break
      add({kind:'弃牌后回收',from:d.card,use:g.source,choices:g.targets,via:d.line,need:g.fragment,
        note:'需要先持有合适的目标，且能将其送入场外。按手牌弃置推断，需确认区域与结算顺序。'})
    }
  }
  return lines
}
