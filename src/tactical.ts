import {
  ROUNDS,SITES,choices,earned,other,place,seeded,sameAction,
  type Action,type Board,type Field,type Setup,type Side,type Token,
} from './battle.ts'
import {rank,type Advice,type Lesson} from './policy.ts'

// Deliberately whitelist the public fields. Never recover the shuffle from the
// match seed, copy a real deck, or read even the opposing hand's array length.
function visible(p:Field,own:boolean):Field{
  return {
    power:p.power,carry:p.carry,score:p.score,battery:p.battery,energy:p.energy,
    priorPlays:p.priorPlays,played:p.played,recent:p.recent,spent:p.spent,hand:own?p.hand:[],deck:[],
  }
}

const draws=(token:Token)=>token.skill==='补给'||token.skill==='侦察'
function pool(tokens:Token[],p:Field){
  const left=tokens.map(t=>t.count)
  // All plays are public. The two most recent rounds still have a separate
  // meaning for the link ability. Unknown cards aren't read from real piles.
  for(const i of [...p.hand,...(p.priorPlays??[]),...p.recent,...p.played])left[i]--
  const cards:number[]=[]
  for(let i=0;i<left.length;i++)for(let n=0;n<left[i];n++)cards.push(i)
  return cards
}
function sample(pool:number[],n:number,random:()=>number){
  const cards=pool.slice()
  const size=Math.min(n,cards.length)
  for(let i=0;i<size;i++){
    const j=i+Math.floor(random()*(cards.length-i))
    const swap=cards[i];cards[i]=cards[j];cards[j]=swap
  }
  cards.length=size
  return cards
}
function asTurn(b:Board,t:Side,p:Field,q:Field):Board{
  return {...b,turn:t,state:t===0?[p,q]:[q,p]}
}

// Ten utility units per actual point. Spending a better-than-average card
// carries a small opportunity cost while a fresh hand is still coming.
function reserve(tokens:Token[],round:number){
  const values=tokens.map(c=>{
    const extra=c.skill==='支援'?4:c.skill==='守备'||c.skill==='驻留'?2:
      c.skill==='突进'||c.skill==='压制'||c.skill==='连携'?1.7:
      c.skill==='强化'||c.skill==='充能'?1:0
    return c.power+extra-c.cost*(round<4 ? .72 : .44)
  })
  let sum=0,n=0
  tokens.forEach((c,i)=>{sum+=values[i]*c.count;n+=c.count})
  return values.map(value=>Math.max(-3,Math.min(3,(value-sum/Math.max(1,n))*.9)))
}

type Outcome={value:number;net:number;next?:Action;reply?:Action}
function solver(s:Setup,b:Board){
  const t=b.turn,u=other(t),last=b.round===ROUNDS
  const own=reserve(s.sides[t].tokens,b.round),enemy=reserve(s.sides[u].tokens,b.round)
  const nextFocus=(b.focus+1)%3
  function outcome(p:Field,q:Field):Outcome{
    const net=earned(p.power,q.power,b.focus)-earned(q.power,p.power,b.focus)
    let value=net*10
    if(last)value+=Math.sign(p.score-q.score+net)*65
    else{
      // Occupying a new lane next round is generally better than stacking
      // carry on one. The featured lane rotates and is worth twice as much.
      for(let i=0;i<3;i++){
        const m=p.carry[i]-q.carry[i]
        value+=Math.sign(m)*Math.min(5.4,1.55+.82*Math.abs(m))*(i===nextFocus?2:1)
      }
      value+=1.1*(p.battery-q.battery)
      for(const i of p.played)value-=own[i]
      for(const i of q.played)value+=enemy[i]
    }
    return {net,value}
  }

  // The last opposing move can contest any lane. Stop testing a continuation
  // as soon as a legal counter proves it inferior to an earlier alternative.
  function counter(p:Field,q:Field,alpha:number):Outcome{
    if(q.spent===2)return outcome(p,q)
    let worst:Outcome|undefined
    for(const reply of choices(s,asTurn(b,u,q,p))){
      const [y,x]=place(s,u,q,p,reply,false)
      const result=outcome(x,y)
      if(!worst||result.value<worst.value){
        worst=result
        worst.reply=reply
        if(result.value<=alpha)break
      }else if(result.value===worst.value&&worst.reply?.lane!==reply.lane){
        // Tied replies do not support a prediction about one particular lane.
        worst.reply=undefined
      }
    }
    return worst!
  }

  return (p:Field,q:Field,move:Action)=>{
    let [x,y]=place(s,t,p,q,move,true)
    let reply:Action|undefined
    if(y.spent===0||(y.spent===1&&x.spent<2)){
      // Predict the intervening decision using the ordinary policy from
      // the rival's seat, on a completely synthetic hand. No user lessons.
      reply=rank(s,asTurn(b,u,y,x),[],false)[0].a
      const [yy,xx]=place(s,u,y,x,reply,true)
      x=xx;y=yy
    }
    let best:Outcome|undefined
    if(x.spent===2)best=counter(x,y,-Infinity)
    else{
      for(const next of choices(s,asTurn(b,t,x,y))){
        const [p2,q2]=place(s,t,x,y,next,false)
        const result=counter(p2,q2,best?.value??-Infinity)
        if(!best||result.value>best.value){best=result;best.next=next}
      }
    }
    if(reply)best!.reply=reply
    return best!
  }
}

function describe(r:Advice,n:number,net:number,replies:number[],unknown:boolean,carry:boolean){
  const prefix=r.exact?'按你在相同局面的纠正。':r.bias>.05?'参考了你的纠正。':''
  const margin=net/n
  const result=margin===0?'0':(margin>0?'+':'')+(unknown?margin.toFixed(1):margin)
  const swing=carry?'下轮在这路保留战力。':r.change>0?'当前净分提高 '+r.change+'。':''
  if(!unknown)return prefix+swing+'推演至本轮结束，我方净分 '+result+'。'
  const count=Math.max(...replies)
  const detail=count>n/2?'其中 '+count+' 次对手回应'+SITES[replies.indexOf(count) as 0|1|2]+'。':''
  return prefix+swing+'按牌组抽样 '+n+' 次，本轮预计平均净分 '+result+'。'+detail
}

/** Rank legal actions on common samples so that alternatives face the same
 * hypothetical hands. Conditioning on the public position keeps replays and
 * explanations independent of RNG state, device speed and hidden information. */
export function tacticalRank(s:Setup,b:Board,lessons:Lesson[]=[],explain=true):Advice[]{
  if(b.over)return []
  const t=b.turn,u=other(t)
  const p=visible(b.state[t],true),q=visible(b.state[u],false)
  const board=asTurn(b,t,p,q)
  const base=rank(s,board,lessons,explain)
  if(base.length<=1)return base
  const own=s.sides[t].tokens,rival=s.sides[u].tokens
  const myPool=pool(own,p),theirPool=pool(rival,q)
  const handSize=5-q.played.filter(i=>!draws(rival[i])).length
  const mayDraw=p.spent===0&&p.hand.some(i=>draws(own[i])&&own[i].cost<=p.energy)
  const unknown=q.spent<2||mayDraw
  // Three potential decisions follow a round opener, only one after
  // the penultimate move. Allocate more samples as the search narrows.
  const n=!unknown?1:p.spent===1?28:q.spent===0?(base.length>10?6:8):16
  const random=seeded(0x5a287e19+b.round*1763+b.focus*521+t*29+p.spent*31+q.spent*11)
  const scenarios=Array.from({length:n},()=>{
    const mine=mayDraw?{...p,deck:sample(myPool,3,random)}:p
    const cards=q.spent===2?[]:sample(theirPool,handSize+3,random)
    const theirs={...q,hand:cards.slice(0,handSize),deck:cards.slice(handSize)}
    return {mine,theirs}
  })
  const solve=solver(s,board)
  const all=base.map(r=>{
    let value=0,net=0
    const replies=[0,0,0],votes:{a:Action;n:number}[]=[]
    for(const {mine,theirs} of scenarios){
      const result=solve(mine,theirs,r.a)
      value+=result.value
      net+=result.net
      if(result.reply&&result.reply.token>=0)replies[result.reply.lane]++
      const a=result.next
      // Don't recommend a follow-up that only exists after a lucky draw.
      if(a&&a.token>=0&&p.hand.indexOf(a.token)!==-1&&
         (a.token!==r.a.token||p.hand.indexOf(a.token)!==p.hand.lastIndexOf(a.token))){
        const vote=votes.find(v=>sameAction(v.a,a))
        if(vote)vote.n++
        else votes.push({a,n:1})
      }
    }
    const next=votes.find(v=>v.n>n/2)?.a
    const score=value/n+r.bias+(r.score-r.bias)*(q.spent===2 ? .001 : .04)
    const card=own[r.a.token]
    const carry=b.round<ROUNDS&&(card?.skill==='守备'||card?.skill==='驻留')
    const uncertain=q.spent<2||Boolean(card&&mayDraw&&draws(card))
    return {...r,score,next,reason:explain?describe(r,n,net,replies,uncertain,carry):''}
  })
  all.sort((x,y)=>Number(y.exact)-Number(x.exact)||y.score-x.score||x.a.token-y.a.token||x.a.lane-y.a.lane)
  for(let i=5;i<all.length;i++)all[i].reason=''
  return all
}
