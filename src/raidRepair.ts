import {change,limitOf,limited,tally,validate,type Card,type Catalog,type Deck} from './cards.ts'
import {indexWork} from './model.ts'
import type {Plan} from './engines.ts'

// Optional edit only. Do not silently reduce the number of theme cards to
// satisfy a raid that can also be used without the cheaper partner.
export function raidRepair(db:Catalog,d:Deck,card:Card,plan:Pick<Plan,'core'|'members'>){
  const w=db.titles.get(d.series)
  if(!w||w.id!==card.series||!d.cards[card.id]||validate(db,d,true).length)return null
  const map=indexWork(w).groups
  const group=map.get(card)?.find(g=>g.kind==='突袭点名')
  if(!group||group.targets.some(t=>d.cards[t.id]))return null
  const stats=tally(db,d)
  const theme=new Set(plan.members)
  const linked=new Set<Card>()
  for(const {card:c} of stats.entries){
    for(const g of map.get(c)??[])if(g.kind==='突袭点名'){
      linked.add(c)
      for(const t of g.targets)if(d.cards[t.id])linked.add(t)
    }
  }
  let best:null|{remove:Card;add:Card;qty:number;deck:Deck;themeDelta:number;score:number}=null
  for(const add of group.targets){
    const max=limitOf(add,d.format)
    if(max===0||add===card||add.kind!=='角色'||add.series!==d.series||add.cost>=card.cost)continue
    for(const {card:remove,qty:n} of stats.entries){
      if(n<2||remove===card||remove.kind!=='角色'||remove.cost!==add.cost||remove.color!==add.color||
          remove.ap!==add.ap||remove.gen>add.gen||plan.core.includes(remove)||linked.has(remove))continue
      if(limited(remove.trigger)&&remove.trigger!==add.trigger)continue
      if(limited(add.trigger)&&remove.trigger!==add.trigger&&stats.triggers[add.trigger]>=4)continue
      const qty=Math.min(2,n-1,max,limited(add.trigger)&&remove.trigger!==add.trigger?4-stats.triggers[add.trigger]:2)
      if(qty<1)continue
      const themeDelta=(+theme.has(add)- +theme.has(remove))*qty
      const score=qty*10+themeDelta*2+(n-qty>=2?2:0)+(add.trigger===remove.trigger?2:0)
        +Number(!!add.trigger)-Number(!!remove.trigger)+Math.sign(add.bp-remove.bp)
      if(best&&best.score>=score)continue
      const deck=change(change(d,remove,-qty),add,qty)
      if(validate(db,deck,true).length)continue
      best={add,remove,qty,deck,themeDelta,score}
    }
  }
  return best
}
