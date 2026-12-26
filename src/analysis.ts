import {COLORS, LIMITED, MAIN, dominant, limitOf, limited, tally, validate, type Card,type Catalog,type Color,type Deck,type Stats} from './cards.ts'

export function choose(n:number,k:number){
  if(!Number.isInteger(n)||!Number.isInteger(k)||n<0||k>n||k<0)return 0
  k=Math.min(k,n-k)
  let z=1
  for(let i=1;i<=k;i++)z=z*(n-i+1)/i
  return z
}
// Draw without replacement. On a mulligan the first hand is set aside and
// only shuffled back AFTER the next seven have been sampled.
export function probability(population:number,hits:number,minimum=1,hand=7,redraw=false){
  if(population<hand || hits<0 || hits>population || hand<1 || (redraw&&population<2*hand))return null
  if(minimum<=0)return 1
  if(minimum>hand||hits<minimum)return 0
  const fail=(n:number,k:number)=>{
    let p=0
    for(let i=0;i<minimum;i++)p+=choose(k,i)*choose(n-k,hand-i)
    return p/choose(n,hand)
  }
  if(!redraw)return Math.max(0,Math.min(1,1-fail(population,hits)))
  let p=0
  for(let i=0;i<minimum;i++){
    const first=choose(hits,i)*choose(population-hits,hand-i)
    if(first)p+=first*fail(population-hand,hits-i)
  }
  return Math.max(0,Math.min(1,1-p/choose(population,hand)))
}
export function shuffle<T>(cards:T[],random:()=>number=Math.random){
  const a=cards.slice()
  for(let i=a.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1))
    ;[a[i],a[j]]=[a[j],a[i]]
  }
  return a
}
export const mainCopies=(s:Stats)=>s.entries.flatMap(({card,qty})=>card.kind==='AP'?[]:Array<Card>(qty).fill(card))
export const pct=(n:number|null)=>n===null?'—':(100*n).toFixed(1)+'%'
export const PROFILES = {
  '均衡':[12,6,6,9,10,5,2,0],
  '低费':[14,9,7,8,8,3,1,0],
  '高费':[11,6,5,8,9,6,3,2],
}
export type Profile = keyof typeof PROFILES
export type Suggestion={deck:Deck;added:number;changes:Record<string,number>;color:Color;stats:Stats;score:number}
export function selectColor(db:Catalog,deck:Deck):Color{
  const primary=dominant(tally(db,deck))
  const cards=db.titles.get(deck.series)!.cards
  const n=(c:Color)=>cards.filter(card=>card.color===c).length
  return primary || (deck.series==='ARK'?'蓝':COLORS.slice().sort((a,b)=>n(b)-n(a))[0])
}
// A transparent, discrete construction heuristic. Evaluate several deterministic
// drafts, keep every existing copy and score the additions by marginal benefit.
export function fill(db:Catalog,deck:Deck,color:Color,profile:Profile='均衡',opt:{focus?:Map<string,number>;mixed?:boolean}={}):Suggestion|null{
  if(validate(db,deck).length)return null
  const candidates=db.titles.get(deck.series)!.cards.filter(c=>opt.mixed|| c.color===color || c.color==='全')
  const orig=tally(db,deck)
  if(orig.total>=MAIN || !candidates.length)return null
  const preferred=new Set(orig.entries.filter(e=>e.card.kind==='角色').map(e=>e.card.name))
  const target=PROFILES[profile]
  const typeGoals={'角色':40,'场地':2,'事件':8,AP:0}
  let best:Suggestion|null=null
  const options=candidates.map(c=>({
    c,limit:limitOf(c,deck.format),raid:c.keywords.includes('突袭'),
    common:c.traits.reduce((n,k)=>n+Math.min(4,orig.traits[k]??0),0),
    power:Math.min(7,c.cost),starter:c.cost===0&&c.gen>0&&c.ap===1&&c.kind!=='事件',
    focus:(opt.focus?.get(c.id)??0) - (opt.mixed&&c.color!==color&&c.color!=='全'?5:0),
  }))
  // Find the available capacity after taking all per-id and trigger caps into account.
  const free={SPECIAL:4-orig.triggers.SPECIAL,COLOR:4-orig.triggers.COLOR,FINAL:4-orig.triggers.FINAL}
  let room=0
  for(const {c,limit} of options){
    let n=limit-(deck.cards[c.id]??0)
    if(limited(c.trigger)){
      n=Math.min(n,free[c.trigger])
      free[c.trigger]-=n
    }
    room+=n
  }
  if(room+orig.total<MAIN)return null
  for(let round=0;round<8;round++){
    const counts={...deck.cards}
    const bins=[...orig.powers], kinds={...orig.kinds}, triggers={...orig.triggers}
    const tags={...orig.traits},names=new Map<string,number>(),raids=new Set<string>()
    let generate=orig.producers
    for(const {card:c,qty} of orig.entries){
      if(c.kind==='角色' && c.cost<=3) names.set(c.name,(names.get(c.name)??0)+qty)
      if(c.keywords.includes('突袭'))raids.add(c.name)
    }
    const delta:Record<string,number>={}
    let n=orig.total
    while(n<MAIN){
      let next:typeof options[number]|null=null,top=-Infinity
      for(let j=0;j<options.length;j++){
        const o=options[j],c=o.c
        const qty=counts[c.id]??0
        const capped=limited(c.trigger)
        if(qty>=o.limit || (capped && triggers[c.trigger]>=4))continue
        const weight=round%3
        let rating=(target[o.power]-bins[o.power]-.5)*(.77+weight*.09)
        rating+=(typeGoals[c.kind]-kinds[c.kind]-.5)*(c.kind==='角色'?.18:.75)
        if(c.kind==='角色' && kinds.角色>=43)rating-=3
        if(c.kind==='事件' && kinds.事件>=10)rating-=5
        if(c.kind==='场地' && kinds.场地>=3)rating-=4
        if(c.trigger)rating+=.75
        if(capped)rating+=(4-triggers[c.trigger])*(c.trigger==='FINAL'?.82:1.0)
        if(o.starter && generate<target[0])rating+=2
        if(c.cost===0 && !o.starter)rating-=2
        if(c.gen>1 && c.cost<=3)rating+=1.25
        if(c.bp>=4000 && c.cost<=5 && c.ap===1)rating+=1.05
        if(c.ap>=2)rating-=.7
        if(c.cost>6)rating-=Math.min(3,(c.cost-6)*.52)
        if(c.color==='全')rating-=1
        if(o.raid)rating+=(names.get(c.name)??0)>0?1.6:-1.3
        if(c.cost<=3 && raids.has(c.name))rating+=2
        if(preferred.has(c.name))rating+=.8
        rating+=c.traits.reduce((s,t)=>s+Math.min(1,(tags[t]||0)*.12),0)*(.55+weight*.2)
        rating+=Math.min(o.common*.14,1.5)
        rating+=o.focus
        // Prefer repeatable three- or four-ofs over unrelated singletons.
        rating+=qty===0?0:qty===1?2.5:qty===2?2.1:qty===3?1.3:-1
        const v=((j+3)*997+(round+1)*617+(j+7)*(round+1)*89)%811
        rating+=v/811*(round===0?.05:1.4)
        if(rating>top){top=rating;next=o}
      }
      if(!next)break
      const {c,power,starter,raid}=next
      counts[c.id]=(counts[c.id]??0)+1
      delta[c.id]=(delta[c.id]??0)+1
      bins[power]++;kinds[c.kind]++;triggers[c.trigger]++
      if(starter)generate++
      if(raid)raids.add(c.name)
      if(c.kind==='角色' && c.cost<=3)names.set(c.name,(names.get(c.name)??0)+1)
      for(const t of c.traits)tags[t]=(tags[t]??0)+1
      n++
    }
    if(n!==MAIN)continue
    const proposal:Deck={...deck,cards:counts,sample:false}
    if(validate(db,proposal,true).length)continue
    const stats=tally(db,proposal)
    // This score is ONLY for internal comparison. It does not estimate win rates.
    const score=bins.reduce((a,count,i)=>a-(count-target[i])**2,0)
      -Math.max(0,target[0]-stats.producers)*4 -Math.abs(kinds.角色-40)
      -Object.values(delta).filter(n=>n===1).length*2
      +LIMITED.reduce((a,t)=>a+triggers[t],0)*1.8
      +stats.triggered*.3 +Math.max(0,...Object.values(stats.traits))*.32
      +[...raids].filter(n=>names.has(n)).length*2
      +options.reduce((s,o)=>s+(delta[o.c.id]||0)*o.focus*.52,0)
    if(!best||score>best.score)best={deck:proposal,added:MAIN-orig.total,changes:delta,color,stats,score}
  }
  return best
}

// Two different card numbers are disjoint groups of physical copies.
// Count hands containing each at least once by inclusion-exclusion.
export function jointProbability(population:number,a:number,b:number,seen=7){
  if(![population,a,b,seen].every(Number.isInteger)||population<seen||seen<1||a<0||b<0||a+b>population)return null
  if(!a||!b||seen===1)return 0
  const d=choose(population,seen)
  return Math.min(1,Math.max(0,1-(choose(population-a,seen)+choose(population-b,seen)-choose(population-a-b,seen))/d))
}
