import {awardAt,choices,describe,earned,other,place,ROUNDS,SITES,lanes,type Setup,type Board,type Field,type Side,type Style,type Action,type Skill} from './battle.ts'

import {effectReason,handEstimate,visibleField} from './battleFx.ts'

type MoveProfile={id:string;lane:number;skill:Skill|'停手';focus:boolean;cost:number;deficit:number;price:number;gain:number}
export type Lesson={
  id:string;date:number;position:string;round:number;second:boolean;energy:number;defending:boolean
  before:MoveProfile;after:MoveProfile;from:string;to:string;name:string;note:string
}
export type Advice={a:Action;score:number;bias:number;exact:boolean;change:number;reason:string;next?:Action}
const clamp=(a:number,b:number,x:number)=>x<a?a:x>b?b:x
export function stateKey(setup:Setup,b:Board){
  const t=b.turn,p=b.state[t],q=b.state[other(t)]
  const tokens=setup.sides[t].tokens
  const ident=(i:number)=>tokens[i].key
  // Only the acting side's hand and public information may affect a decision.
  return JSON.stringify([setup.sides[t].origin,b.round,b.focus,p.spent,q.spent,p.energy,q.energy,
    p.score,q.score,p.power,q.power,p.carry,q.carry,p.battery,q.battery,p.hand.map(ident).sort(),p.played.map(ident),p.recent.map(ident)])
}
function profile(s:Setup,b:Board,a:Action):MoveProfile{
  if(a.token===-1)return {id:'pass',skill:'停手',lane:-1,focus:false,cost:0,deficit:0,price:0,gain:0}
  const t=b.turn,p=b.state[t],q=b.state[other(t)],k=s.sides[t].tokens[a.token],i=a.lane
  return {id:k.key,skill:k.skill,lane:i,focus:i===b.focus,cost:k.cost,deficit:Math.sign(q.power[i]-p.power[i]),
    price:Math.floor(3*k.cost/p.energy),gain:Math.sign(k.power+p.power[i]-q.power[i])}
}
export function lesson(s:Setup,b:Board,before:Action,after:Action,note='',stamp=Date.now()):Lesson{
  const t=b.turn
  return {id:stamp.toString(36)+'-'+Math.random().toString(36).slice(2),date:stamp,position:stateKey(s,b),round:b.round,
    second:!!b.state[t].spent,energy:b.state[t].energy,defending:b.state[other(t)].spent===2,
    before:profile(s,b,before),after:profile(s,b,after),from:describe(s,t,before),to:describe(s,t,after),
    name:s.sides[t].label,note:note.trim().slice(0,180)}
}
function similar(a:MoveProfile,b:MoveProfile){
  if(a.skill==='停手'||b.skill==='停手')return 0
  if(a.focus!==b.focus||a.deficit!==b.deficit)return 0
  return ((a.id===b.id?1.45:a.skill===b.skill?.77:0)+(a.gain===b.gain?.31:0)+(a.price===b.price?.16:0))*(a.lane===b.lane?1:.78)
}
function preferences(s:Setup,b:Board,examples:Lesson[]){
  if(!s.trained||!examples.length)return undefined
  const key=stateKey(s,b),p=b.state[b.turn],f=b.state[other(b.turn)].spent===2
  const latest=examples.slice(0,180)
  const exact=latest.find(sample=>sample.position===key)
  const seen=latest.filter(sample=>sample.second===!!p.spent&&sample.defending===f&&Math.abs(b.round-sample.round)<=2&&Math.abs(p.energy-sample.energy)<=2)
  return (a:Action)=>{
    const item=profile(s,b,a)
    if(exact)return {exact:true,bias:exact.after.id===item.id&&exact.after.lane===a.lane?500:0}
    let bias=0
    for(let i=0;i<seen.length;i++){
      const sample=seen[i]
      bias+=(similar(sample.after,item)-similar(sample.before,item))*(1-i/Math.max(seen.length,12)*.76)
    }
    return {exact:false,bias:clamp(-3.8,3.8,bias)}
  }
}
function inc(p:Field,q:Field,focus:Board['focus']){
  return earned(p.power,q.power,focus)-earned(q.power,p.power,focus)
}
// Pure scoring models an opponent's remaining opportunities without looking at
// any opponent hand or either player's deck order. An unopposed last move can
// optimize the exact round result.
function evaluate(p:Field,q:Field,b:Board,style:Style){
  const settled=q.spent===2&&p.spent===2,final=b.round===ROUNDS
  let value=0
  for(let i=0;i<3;i++){
    const m=p.power[i]-q.power[i],w=awardAt(b,i)
    const premium=style==='抢攻'&&w===2?1.23:style==='稳守'&&w===1?1.09:1
    if(settled)value+=w*Math.sign(m)*(final?24:8)
    else {
      const close=style==='稳守'?2.9:style==='抢攻'?1.9:2.35
      value+=w*premium*(Math.sign(m)*2.45+clamp(-6,6,m)*.47+Math.tanh(m/5)*close)
      if(m>0&&m<=2&&q.spent<2)value-=.54*w
    }
    if(!final){
      const later=i===(b.focus+1)%3?1.5:1
      value+=Math.min(4,p.carry[i])*later*(style==='稳守'?.83:.57)
    }
  }
  if(!final)value+=p.battery*.95
  if(p.spent<2)value+=Math.min(5,p.energy)*.12
  if(settled&&final){
    const result=p.score-q.score+inc(p,q,b.focus)
    value+=Math.sign(result)*68
  }
  return value
}
function bestFollow(s:Setup,b:Board,t:Side,p:Field,q:Field,current:number){
  if(p.spent>=2)return {value:current,move:undefined}
  const style=s.styles[t],tokens=s.sides[t].tokens
  let best=evaluate({...p,spent:2},q,b,style),move:Action|undefined
  for(let j=0;j<p.hand.length;j++){
    const token=p.hand[j]
    if(tokens[token].cost>p.energy||p.hand.indexOf(token)<j)continue
    for(let lane=0;lane<3;lane++){
      const a={token,lane}
      const [x,y]=place(s,t,p,q,a,false)
      const score=evaluate(x,y,b,style)
      if(score>best){best=score;move=a}
    }
  }
  return {value:best,move}
}
function reasonFor(s:Setup,b:Board,a:Action,p:Field,q:Field,bias:number,next?:Action){
  const side=b.turn,own=b.state[side],enemy=b.state[other(side)]
  if(a.token<0)return bias>100?'按你在相同局面的纠正，保留手牌并结束本轮。':own.hand.every(i=>s.sides[side].tokens[i].cost>own.energy)?'手中没有能量足够的牌，结束本轮。':'保留手牌，当前阵地已足以维持预期得分。'
  const k=s.sides[side].tokens[a.token]
  const i=a.lane,delta=p.power[i]-q.power[i],prev=own.power[i]-enemy.power[i]
  const lead=delta===0?'追平敌方':delta>0?'领先 '+delta+' 点战力':'还差 '+(-delta)+' 点追平'
  const swing=prev<=0&&delta>0?'可拿下':prev<0&&delta===0?'能阻止对手独得':prev>0?'可巩固':'可争夺'
  const parts=[k.cost+' 点能量投入'+SITES[i as 0|1|2]+'，'+lead+'，'+swing+awardAt(b,i)+' 分。']
  if(k.fx)parts.push(effectReason(k,own,enemy,i))
  if(!k.fx&&k.skill==='压制'&&enemy.power[i]>0)parts.push('同时削去 '+(enemy.power[i]-q.power[i])+' 点敌方战力。')
  if(!k.fx&&k.skill==='支援')parts.push('其余两路各获得 1 点战力。')
  if(!k.fx&&(k.skill==='驻留'||k.skill==='守备')&&b.round<ROUNDS)parts.push('下轮仍有 '+p.carry[i]+' 点驻守战力。')
  if(next&&p.spent<2&&!k.fx?.some(x=>x.op==='discard'||x.op==='search'&&x.onHit))parts.push('若局势不变，下一手可打「'+describe(s,side,next)+'」。')
  if(bias>100)parts.unshift('采用你对相同局面的纠正。')
  else if(bias>.05)parts.push('参考了你在相似局面的偏好。')
  return parts.join('')
}
type Score={a:Action;score:number;bias:number;exact:boolean;change:number;next?:Action}
export function rank(s:Setup,b:Board,examples:Lesson[]=[],explain=true):Advice[]{
  const moves=choices(s,b)
  if(!moves.length)return []
  const t=b.turn,p=visibleField(b.state[t],true),q=visibleField(b.state[other(t)],false),style=s.styles[t]
  const estimates=new Map<number,number>()
  const adjust=preferences(s,b,examples),start=inc(p,q,b.focus)
  const all:Score[]=[]
  for(const a of moves){
    const [x,y]=place(s,t,p,q,a,false)
    const immediate=evaluate(x,y,b,style)
    const follow=bestFollow(s,b,t,x,y,immediate)
    const change=inc(x,y,b.focus)-start
    const next=follow.move
    let score=p.spent===0&&a.token>=0?
      (q.spent===2?follow.value+.012*immediate:follow.value*.54+immediate*.46):immediate
    if(a.token>=0){
      const c=s.sides[t].tokens[a.token]
      if(b.round<ROUNDS){
        if(c.fx){
          if(!estimates.has(a.token))estimates.set(a.token,handEstimate(s.sides[t].tokens,p,c))
          score+=estimates.get(a.token)!
        }else{
          score+=(c.skill==='补给'||c.skill==='侦察')?.46:0
          if(c.skill==='充能'&&x.spent<2)score+=.28
        }
        score-=.026*c.power
      }
      if(style==='抢攻'&&a.lane===b.focus&&q.spent<2)score+=.81
      if(style==='稳守'&&x.power[a.lane]-y.power[a.lane]>3&&q.spent<2)score+=.42
    }else if(moves.length>1&&q.spent<2)score-=5
    const learned=adjust?.(a)
    const bias=learned?.bias||0
    all.push({a,score:score+bias,bias,exact:!!learned?.exact&&bias>0,change,next})
  }
  all.sort((a,b)=>b.score-a.score||a.a.token-b.a.token||a.a.lane-b.a.lane)
  return all.map((r,i)=>{
    let reason=''
    if(explain&&i<5){
      const [x,y]=place(s,t,p,q,r.a,false)
      reason=reasonFor(s,b,r.a,x,y,r.bias,r.next)
    }
    return {...r,reason}
  })
}
