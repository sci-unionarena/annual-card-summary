// Battle snapshots contain a bounded list of data instructions. They never
// include card text, functions or URLs. All targets are local unit indices.
import {instructions,type Token,type Field} from './battle.ts'

type Simple={op:'draw'|'discard'|'boost'|'assist'|'reduce'|'charge'|'clear';n:number}
export type SearchFx={
  op:'search';n:number;take:number;ids:number[]
  groups?:number[][];unique?:number[];rest:'bottom'|'keep'|'discard'
  onHit?:number;minHit?:number;onMiss?:number;perHit?:true;optionalDeploy?:true
}
export type BattleFx=Simple|SearchFx|{op:'link';n:number;ids:number[]}|{op:'defer'}
// Kept in the reconstructed frame only. The public text and saved AI
// recommendation must never contain these private card identities.
export type BattleEvent={op:BattleFx['op'];text:string;amount:number;looked?:number;cards?:{id:number;result:string}[]}

export function validFx(value:unknown,tokenCount:number):value is BattleFx[]{
  const int=(n:unknown,min:number,max:number)=>typeof n==='number'&&Number.isInteger(n)&&n>=min&&n<=max
  const list=(a:unknown):a is number[]=>Array.isArray(a)&&a.length<=tokenCount&&a.every(i=>int(i,0,tokenCount-1))
  const ids=(a:unknown):a is number[]=>list(a)&&new Set(a).size===a.length
  if(!int(tokenCount,1,50)||!Array.isArray(value)||!value.length||value.length>8)return false
  return value.every((x:BattleFx)=>{
    if(!x||typeof x!=='object'||Array.isArray(x))return false
    const keys=(s:string)=>Object.keys(x).every(k=>s.split(' ').includes(k))
    if(x.op==='defer')return keys('op')&&value.length===1
    if(x.op==='link')return keys('op n ids')&&ids(x.ids)&&int(x.n,1,8)
    if(x.op!=='search')return keys('op n')&&['draw','discard','boost','assist','reduce','charge','clear'].includes(x.op)&&int(x.n,1,x.op==='clear'?20:8)
    if(!keys('op n ids take groups unique rest onHit minHit onMiss perHit optionalDeploy')||!int(x.n,1,25)||!int(x.take,1,x.n)||!ids(x.ids)||
        !['bottom','discard','keep'].includes(x.rest))return false
    if('perHit' in x&&(x.perHit!==true||x.onHit!==1||x.minHit)||'optionalDeploy' in x&&x.optionalDeploy!==true)return false
    if('minHit' in x&&(!x.onHit||!int(x.minHit,1,x.take))||'onHit' in x&&!int(x.onHit,1,8)||'onMiss' in x&&!int(x.onMiss,1,8))return false
    if('unique' in x&&(!list(x.unique)||x.unique.length!==tokenCount))return false
    if('groups' in x){
      if('unique' in x||!Array.isArray(x.groups)||x.groups.length!==x.take||!int(x.take,2,3)||!x.groups.every(ids))return false
      const all=new Set(x.groups.flat())
      return all.size===x.ids.length&&x.ids.every(i=>all.has(i))
    }
    return true
  })
}

// Names and trait/group ordinals depend on deck order. Compare the actual
// equivalence classes, including distinct-print-name search limits.
export function fxKey(t:Token,tokens:Token[]){
  const map=(a:number[])=>a.map(i=>tokens[i].key).sort()
  return t.fx?.map(x=>{
    if(x.op==='link')return [x.op,x.n,map(x.ids)]
    if(x.op!=='search')return [x.op,'n'in x?x.n:null]
    const classes=new Map<number,number[]>()
    x.unique?.forEach((group,i)=>{
      if(!classes.has(group))classes.set(group,[])
      classes.get(group)!.push(i)
    })
    return [x.op,x.n,x.take,map(x.ids),x.rest,x.onHit,x.minHit,x.onMiss,x.perHit,x.optionalDeploy,
      x.groups?.map(map).map(a=>JSON.stringify(a)).sort(),[...classes.values()].map(map).map(a=>JSON.stringify(a)).sort()]
  })
}

export const labels={search:'检索',link:'衔接',draw:'抽牌',discard:'弃牌',boost:'增援',reduce:'削弱',
  charge:'回能',assist:'协同',clear:'击破',defer:'普通部署'}
export const executable=(t:Token)=>!!t.fx?.some(x=>x.op!=='defer')
export function effectName(t:Pick<Token,'fx'|'skill'>){
  return t.fx?.map(x=>labels[x.op]).join('·')??t.skill
}
export function effectText(t:Pick<Token,'fx'|'skill'>){
  if(!t.fx)return instructions[t.skill]
  return t.fx.map(x=>{
    switch(x.op){
      case 'defer':return '检索条件或时点超出练习范围，仅部署基础战力'
      case 'search':return '看顶 '+x.n+' 张，'+(x.groups?'各组至多取 1 张':(x.unique?'不同名':'匹配')+'至多取 '+x.take+' 张')+
        '（本组 '+x.ids.length+' 种目标），余牌'+({keep:'留顶',bottom:'沉底',discard:'移出'})[x.rest]+
        (x.perHit?'，每取 1 张弃 1 张':x.onHit?'，取到'+(x.minHit?'至少 '+x.minHit+' 张':'牌')+'后弃 '+x.onHit+' 张':'')+(x.onMiss?'，落空抽 '+x.onMiss+' 张':'')+(x.optionalDeploy?'，跳过可选追加部署':'')
      case 'link':return '本轮或上轮已打出匹配的低费底座（组内 '+x.ids.length+' 种），本路 +'+x.n
      case 'draw':return '抽 '+x.n+' 张'
      case 'discard':return '弃 '+x.n+' 张手牌'
      case 'boost':return '本路己方 +'+x.n
      case 'assist':return '本路已有己方战力时 +'+x.n
      case 'reduce':return '本路敌方 −'+x.n+'，最低为 0'
      case 'clear':return '本路敌方战力不超过 '+x.n+' 时清零'
      case 'charge':return '本轮恢复 '+x.n+' 点能量'
    }
  }).join('，随后')+'。'
}
export function drawDepth(t:Token){
  if(!t.fx)return t.skill==='侦察'?3:t.skill==='补给'?1:0
  return t.fx.reduce((n,x)=>n+(x.op==='search'?x.n+(x.onMiss??0):x.op==='draw'?x.n:0),0)
}
export function linkedFx(x:Extract<BattleFx,{op:'link'}>,p:Field){
  return p.played.some(i=>x.ids.includes(i))||p.recent.some(i=>x.ids.includes(i))
}
export function tacticalValue(t:Token){
  return t.fx?.reduce((v,x)=>{
    switch(x.op){
      case 'boost':return v+x.n
      case 'assist':case 'link':return v+x.n*.35
      case 'clear':case 'reduce':return v+Math.min(3,x.n*.6)
      case 'draw':return v+x.n*.6
      case 'discard':return v-x.n*.32
      case 'charge':return v+x.n*.5
      case 'search':return v+(x.ids.length?x.take*.7:0)
      default:return v
    }
  },0)??0
}
function priority(c:Token,p:Field){
  const playable=p.spent<2&&p.energy>=c.cost
  return c.power+tacticalValue(c)-.72*c.cost+(playable?8:0)
}
// Process physical slots in descending utility. For separate quotas an
// augmenting path moves a dual target to its other group if necessary.
export function pickSearch(fx:SearchFx,top:number[],tokens:Token[],p:Field){
  const order=top.map((id,i)=>({i,id})).filter(v=>fx.ids.includes(v.id))
    .sort((a,b)=>priority(tokens[b.id],p)-priority(tokens[a.id],p)||a.i-b.i)
  const chosen:number[]=[]
  const groups=fx.groups
  if(groups){
    const match=(slot:number,seen:Set<number>):boolean=>{
      for(let g=0;g<groups.length;g++){
        if(seen.has(g)||!groups[g].includes(top[slot]))continue
        seen.add(g)
        if(chosen[g]===undefined||match(chosen[g],seen)){
          chosen[g]=slot
          return true
        }
      }
      return false
    }
    for(const {i} of order)match(i,new Set())
    return chosen.filter(i=>i!==undefined)
  }
  const names=new Set<number>()
  for(const {i,id} of order){
    if(fx.unique){
      if(names.has(fx.unique[id]))continue
      names.add(fx.unique[id])
    }
    chosen.push(i)
    if(chosen.length===fx.take)break
  }
  return chosen
}

// next.hand and next.power are fresh copies owned by place(). The no-draw
// path never inspects a deck or uses an unrevealed draw to change lane power.
export function runFx(tokens:Token[],program:BattleFx[],p:Field,next:Field,q:Field,lane:number,draw:boolean,events?:BattleEvent[]){
  let rival=q
  function drawCards(n:number){
    const cards=next.deck.slice(0,n)
    next.deck=next.deck.slice(cards.length)
    next.hand.push(...cards)
    events?.push({op:'draw',text:'抽到 '+cards.length+' 张'+(cards.length<n?'（牌库不足）':''),amount:cards.length,cards:cards.map(id=>({id,result:'抽入手牌'}))})
  }
  function discard(n:number){
    const removed:number[]=[]
    for(let i=0;i<n&&next.hand.length;i++){
      let worst=0
      for(let j=1;j<next.hand.length;j++){
        if(priority(tokens[next.hand[j]],next)<priority(tokens[next.hand[worst]],next))worst=j
      }
      removed.push(next.hand.splice(worst,1)[0])
    }
    next.discard=[...(next.discard??[]),...removed]
    events?.push({op:'discard',text:'从手牌弃置 '+removed.length+' 张',amount:removed.length,cards:removed.map(id=>({id,result:'从手牌弃置'}))})
  }
  for(const fx of program){
    const op=fx.op
    if(op==='defer'){
      events?.push({op,text:'检索未启用，仅结算基础战力',amount:0})
    }else if(op==='search'){
      if(!draw)continue
      const top=next.deck.slice(0,fx.n)
      const selected=pickSearch(fx,top,tokens,next)
      const rest=top.filter((_,j)=>!selected.includes(j))
      next.hand.push(...selected.map(j=>top[j]))
      next.deck=next.deck.slice(top.length)
      if(fx.rest==='keep')next.deck.unshift(...rest)
      if(fx.rest==='bottom')next.deck.push(...rest)
      if(fx.rest==='discard')next.out=[...(next.out??[]),...rest]
      const n=selected.length
      events?.push({op,amount:n,looked:top.length,cards:top.map((id,j)=>{
        const result=selected.includes(j)?'取入手牌':
          (fx.ids.includes(id)?'匹配未选':'不匹配')+' · '+({keep:'留顶',bottom:'沉底',discard:'移出'})[fx.rest]
        return {id,result}
      }),text:'查看 '+top.length+' 张，'+(n?'取入 '+n+' 张':'未命中')+
        (rest.length?'，'+rest.length+' 张'+({keep:'留顶',bottom:'沉底',discard:'移出'})[fx.rest]:'')})
      if(fx.onHit&&n>=(fx.minHit??1))discard(fx.perHit?n:fx.onHit)
      if(fx.onMiss&&!n)drawCards(fx.onMiss)
    }else if(op==='draw'){
      if(draw)drawCards(fx.n)
    }else if(op==='discard'){
      if(draw)discard(fx.n)
    }else if(op==='charge'){
      next.energy+=fx.n
      events?.push({op,amount:fx.n,text:'本轮能量 +'+fx.n+'，余 '+next.energy})
    }else if(op==='reduce'||op==='clear'){
      const power=rival.power[lane]
      const n=op==='clear'?(power<=fx.n?power:0):Math.min(power,fx.n)
      if(n){
        rival={...rival,power:[...rival.power]}
        rival.power[lane]-=n
      }
      events?.push({op,amount:n,text:n?'敌方战力 −'+n+'，余 '+(power-n):power?'超过击破上限':'此路没有敌方战力'})
    }else{
      const n=op==='link'&&!linkedFx(fx,p)||op==='assist'&&!p.power[lane]?0:fx.n
      next.power[lane]+=n
      events?.push({op,amount:n,text:n?labels[op]+'使本路 +'+n:op==='link'?'未打出匹配底座':'此路原无己方战力'})
    }
  }
  return rival
}

// Construct a belief from the recipe and known zones only. Discarded or
// removed cards of the opposing player may contain private draw information.
export function visibleField(p:Field,own:boolean):Field{
  return {
    power:p.power,carry:p.carry,score:p.score,battery:p.battery,energy:p.energy,
    priorPlays:p.priorPlays,played:p.played,recent:p.recent,spent:p.spent,hand:own?p.hand:[],deck:[],
    publicSize:p.publicSize,discard:own?p.discard:undefined,out:own?p.out:undefined
  }
}
export function remaining(tokens:Token[],p:Field){
  const left=tokens.map(t=>t.count)
  for(const zone of [p.hand,p.priorPlays,p.recent,p.played,p.discard,p.out]){
    if(zone)for(const i of zone)left[i]--
  }
  return left.map(n=>Math.max(0,n))
}

export function handEstimate(tokens:Token[],p:Field,t:Token){
  if(!t.fx)return 0
  let score=0
  for(const x of t.fx){
    if(x.op==='charge'&&!p.spent)score+=.14*x.n
    if(x.op==='draw')score+=.46*x.n
    if(x.op==='discard')score-=.24*x.n
    if(x.op!=='search')continue
    const counts=remaining(tokens,p)
    const size=counts.reduce((n,c)=>n+c,0)
    const hit=(ids:number[])=>{
      const hits=ids.reduce((n,i)=>n+counts[i],0)
      let miss=1
      for(let i=0;i<Math.min(x.n,size);i++)miss*=Math.max(0,size-hits-i)/(size-i)
      return 1-miss
    }
    const one=hit(x.ids)
    // Only the single-hit term is exact under random order. Estimate the
    // marginal value of more cards conservatively when quotas can overlap.
    const copies=x.ids.reduce((sum,i)=>sum+counts[i],0)
    let cap=x.take
    if(x.unique)cap=Math.min(cap,new Set(x.ids.filter(i=>counts[i]).map(i=>x.unique![i])).size)
    if(x.groups)cap=Math.min(cap,x.groups.reduce((sum,ids)=>sum+hit(ids),0))
    const extra=Math.max(0,Math.min(cap,x.n*copies/Math.max(1,size))-one)
    score+=.68*one+.38*extra-.23*(x.onHit??0)*(x.perHit?one+extra:x.minHit?extra:one)+.46*(x.onMiss??0)*(1-one)
  }
  return score
}

export function effectReason(t:Token,p:Field,q:Field,lane:number){
  if(!t.fx)return ''
  return t.fx.map(x=>{
    if(x.op==='link')return linkedFx(x,p)?'底座已打出，衔接 +'+x.n+'。':'本轮和上轮没有匹配底座，衔接不加战力。'
    if(x.op==='assist'&&!p.power[lane])return '本路没有既有战力，协同不加成。'
    if(x.op==='clear'&&q.power[lane]>x.n)return '敌方超过击破上限。'
    if(x.op==='reduce')return '实际削去 '+Math.min(q.power[lane],x.n)+' 点敌方战力。'
    return effectText({...t,fx:[x]})
  }).join('')
}

// One copy is the acting unit. The printed target count is not a statement
// about the current order, the current hand, or how many are still in play.
export function targetCopies(t:Token,tokens:Token[],op:'search'|'link'){
  const fx=t.fx?.find(x=>x.op===op)
  if(!fx||!(fx.op==='search'||fx.op==='link'))return
  return fx.ids.reduce((n,id)=>n+tokens[id].count-Number(tokens[id].key===t.key),0)
}
