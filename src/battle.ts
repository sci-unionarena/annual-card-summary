// 棱镜战线 is a standalone deck-profile experiment. The three relays, round
// economy and abilities below are original. No external card assets or rules.
import {compileFx} from './compileFx.ts'
import {runFx,type BattleFx,type BattleEvent} from './battleFx.ts'
import {shuffle} from './analysis.ts'
import {evidenceFor} from './evidence.ts'
import {tally,validate,clean,type Card,type Deck,type Catalog} from './cards.ts'
export const RULE=1
export const ROUNDS=6
export const SITES=['左路','中路','右路'] as const
export const STYLES=['均衡','抢攻','稳守'] as const
export type Style=typeof STYLES[number]
export type Side=0|1
export type Lane=0|1|2
export type Triple=[number,number,number]
export type Pair<T>=[T,T]
export type Decision='human'|'ai'|'coach'|'hint'
export const instructions={
  '突进':'目标已有敌方战力时，额外增加 2 点。',
  '压制':'令目标的敌方战力减少 2 点，最低为 0。',
  '守备':'在这条战线为下一轮保留 3 点战力。',
  '补给':'从牌库抽 1 张，下一次行动选择更多。',
  '侦察':'从牌库前 3 张中取费用最低的 1 张。',
  '充能':'本轮立即恢复 2 点能量，可用于第二次行动。',
  '支援':'在另外两条战线各增加 1 点战力。',
  '连携':'与本轮或上一轮己方任一卡有相同特征时，额外增加 3 点。',
  '强化':'已有己方战力时，额外增加 2 点。',
  '驻留':'下一轮在此路保留 2 点战力，同时多获得 1 能量。',
  '部署':'只提供印在牌上的战力。',
}
export type Skill=keyof typeof instructions
export const ROLES:Record<Skill,string>={
  '突进':'先锋','压制':'制动器','守备':'壁垒','补给':'运输机','侦察':'探针','充能':'电池',
  '支援':'中继站','连携':'调谐器','强化':'增幅器','驻留':'信标','部署':'哨兵',
}
export type Token={fx?:BattleFx[];name:string;cost:number;power:number;skill:Skill;color:Card['color'];tags:number[];count:number;key:string}
export type Force={label:string;series:string;tokens:Token[];custom:boolean;origin:string;recipe:Record<string,number>}
export type Setup={v:1;sides:Pair<Force>;styles:Pair<Style>;seed:number;first:Side;mode:'auto'|'play';trained:boolean;batch?:string;thinking?:boolean}
export type Field={discard?:number[];out?:number[];publicSize?:number;priorPlays?:number[];hand:number[];deck:number[];energy:number;spent:number;score:number;power:Triple;carry:Triple;battery:number;recent:number[];played:number[]}
export type Board={round:number;turn:Side;focus:Lane;state:Pair<Field>;over:boolean}
export type Action={token:number;lane:number}
// Snapshot only the public recommendation, with rounded policy scores.
// Millipoints preserve the relative scale of the chosen strategy.
export type TraceRow=[token:number,lane:number,score:number,bias:number,net:number]
export type MoveTrace={v:1;strategy:'standard'|'deep';count:number;top:TraceRow[];reason:string}
export type Step=Action&{by:Decision;trace?:MoveTrace;proposed?:Action;note?:string;trained?:boolean}
export type Result={round:number;focus:Lane;power:Pair<Triple>;award:Pair<number>;totals:Pair<number>}
export type Frame={board:Board;result?:Result;effects?:BattleEvent[]}
export type RecordGame={id:string;date:number;setup:Setup;steps:Step[];score:Pair<number>;title?:string}
export const PASS:Action={token:-1,lane:-1}
export const other=(s:Side):Side=>s===0?1:0
export const seats:Side[]=[0,1]
export const lanes:Lane[]=[0,1,2]
export const actionKey=(a:Action)=>a.token+'@'+a.lane
export const sameAction=(a:Action,b:Action)=>a.token===b.token&&a.lane===b.lane
export function seeded(seed:number){
  let state=seed|0
  return ()=>{
    state=(state+0x6d2b79f5)|0
    let x=state
    x=Math.imul(x^(x>>>15),x|1)
    x^=x+Math.imul(x^(x>>>7),x|61)
    return ((x^(x>>>14))>>>0)/4294967296
  }
}
// Pick a single practice role. Quoted abilities, costs and life-trigger text
// cannot establish that an action belongs to this unit.
export function practiceSignal(c:Card){
  if(c.kind==='场地')return
  const body=evidenceFor(c)?.body
  if(!body)return
  const table:[string,string,Skill][]=[
    ['对方','退场','压制'],['对方','BP下降','压制'],['对方','转为休息','压制'],
    ['己方','查看牌库顶','侦察'],['己方','增加产能','充能'],['己方','抽牌','补给'],
  ]
  for(const [owner,label,skill] of table){
    const span=body.evidence.find(v=>v.field==='actions'&&!v.scope&&v.label===label&&v.owner===owner)
    if(span)return {skill,reason:'正文 · '+owner+label+(span.optional?'（可选）':'')}
  }
}
export function mappedSkill(c:Card):Skill{
  const signal=practiceSignal(c)
  if(signal)return signal.skill
  const text=c.keywords.join(' ')
  if(c.kind==='场地')return '驻留'
  if(/压制|狙击|伤害/.test(text)||c.trigger==='SPECIAL')return '压制'
  if(/突袭|冲击|攻击时/.test(text)||c.trigger==='RAID')return '突进'
  if(/检索/.test(text))return '侦察'
  if(/护盾|防御/.test(text))return '守备'
  if(/支援/.test(text))return '支援'
  if(/充能/.test(text))return '充能'
  if(/抽卡|回收/.test(text))return '补给'
  if(/联动/.test(text)&&c.traits.length)return '连携'
  if(/强化/.test(text))return '强化'
  if(c.trigger==='DRAW'||c.trigger==='GET')return '补给'
  if(c.trigger==='FINAL'||c.gen>=2)return '充能'
  if(c.trigger==='COLOR'||c.kind==='事件')return '支援'
  if(c.trigger==='ACTIVE')return '守备'
  if(c.traits.length&&/启动主要|登场时/.test(text))return '连携'
  if(/移动|退场时/.test(text))return '强化'
  return '部署'
}
export function toForce(db:Catalog,deck:Deck,legacy=false):Force{
  if(validate(db,deck,true).length)throw Error('请使用已通过构筑检查的 50 张牌组')
  const tags=new Map<string,number>()
  const work=db.titles.get(deck.series)!
  const selected=tally(db,deck).entries.filter(e=>e.card.kind!=='AP')
  const roster=selected.map(e=>e.card)
  const tokens=selected.map(({card,qty},i):Token=>{
    const previous=legacy&&!card.sourceId?evidenceFor(card)?.index:undefined
    const c=previous?{...card,gen:previous.gen,traits:previous.traits??card.traits}:card
    const skill=mappedSkill(c)
    const cost=Math.max(1,Math.min(6,Math.round(c.cost*.84)+1+Math.max(0,c.ap-1)))
    const bp=c.bp?Math.min(10,Math.round(c.bp/650)):cost
    const power=Math.max(2,Math.min(11,1+Math.round(cost*.55+bp*.64)+(skill==='部署'?1:0)-(c.kind==='事件'?1:0)))
    const name=c.sourceId&&!c.official?c.name:(c.color==='全'?'星':c.color)+'·'+ROLES[skill]+' '+String(i+1).padStart(2,'0')
    const keys=c.traits.map(clean).filter(Boolean).map(t=>{
      if(!tags.has(t))tags.set(t,tags.size)
      return tags.get(t)!
    })
    const fx=legacy?[]:compileFx(card,roster)
    return {name,cost,power,skill,color:c.color,tags:keys,count:qty,key:c.id,...(fx.length?{fx}:{})}
  })
  return {tokens,label:deck.name,series:work.name,origin:deck.series,custom:!!work.custom,recipe:{...deck.cards}}
}
function freshField(force:Force,seed:number):Field{
  const stack=shuffle(force.tokens.flatMap((t,i)=>Array(t.count).fill(i) as number[]),seeded(seed))
  return {hand:stack.splice(0,5),deck:stack,energy:4,spent:0,score:0,power:[0,0,0],carry:[0,0,0],battery:0,recent:[],played:[]}
}
const focusAt=(seed:number,round:number):Lane=>((seed%3+round-1)%3) as Lane
export function begin(s:Setup):Board{
  return {round:1,turn:s.first,focus:focusAt(s.seed,1),over:false,
    state:[freshField(s.sides[0],s.seed),freshField(s.sides[1],s.seed^0x27d4eb2d)]}
}
export const awardAt=(board:Board,lane:number)=>lane===board.focus?2:1
export function earned(a:Triple,b:Triple,focus:Lane){
  let amount=0
  for(let i=0;i<3;i++)if(a[i]>b[i])amount+=i===focus?2:1
  return amount
}
export function choices(setup:Setup,b:Board):Action[]{
  if(b.over)return []
  const p=b.state[b.turn],tokens=setup.sides[b.turn].tokens
  const all:Action[]=[]
  for(const token of new Set(p.hand)){
    if(tokens[token].cost>p.energy)continue
    for(const lane of lanes)all.push({token,lane})
  }
  all.push(PASS)
  return all
}
export function legal(setup:Setup,b:Board,a:Action){
  if(b.over||!Number.isInteger(a.token)||!Number.isInteger(a.lane))return false
  if(sameAction(a,PASS))return true
  const p=b.state[b.turn]
  return p.spent<2&&a.lane>=0&&a.lane<3&&p.hand.includes(a.token)&&setup.sides[b.turn].tokens[a.token].cost<=p.energy
}
export function linked(setup:Setup,p:Field,t:Side,card:Token){
  const matches=(n:number)=>setup.sides[t].tokens[n].tags.some(tag=>card.tags.includes(tag))
  return p.recent.some(matches)||p.played.some(matches)
}
// The same deterministic transfer function is used by the game, move
// explanation, replay and AI. With draw=false a search never reads a hidden draw.
export function place(setup:Setup,side:Side,p:Field,q:Field,a:Action,draw:boolean,events?:BattleEvent[]):Pair<Field>{
  if(a.token===-1)return [{...p,spent:2},q]
  const {token,lane}=a
  const c=setup.sides[side].tokens[token]
  const hand=p.hand.slice()
  hand.splice(hand.indexOf(token),1)
  const next:Field={...p,hand,spent:p.spent+1,energy:p.energy-c.cost,played:[...p.played,token],power:[...p.power]}
  let opponent=q
  let base=c.power
  if(c.fx)opponent=runFx(setup.sides[side].tokens,c.fx,p,next,q,lane,draw,events)
  else switch(c.skill){
    case '突进':if(q.power[lane]>0)base+=2;break
    case '压制':
      opponent={...q,power:[...q.power]}
      opponent.power[lane]=Math.max(0,q.power[lane]-2);break
    case '守备':case '驻留':
      next.carry=[...p.carry]
      next.carry[lane]+=c.skill==='守备'?3:2
      if(c.skill==='驻留')next.battery++
      break
    case '补给':case '侦察':
      if(draw&&p.deck.length){
        let slot=0
        if(c.skill==='侦察')for(let j=1;j<Math.min(3,p.deck.length);j++){
          if(setup.sides[side].tokens[p.deck[j]].cost<setup.sides[side].tokens[p.deck[slot]].cost)slot=j
        }
        next.deck=p.deck.slice()
        next.hand.push(next.deck.splice(slot,1)[0])
      }
      break
    case '充能':next.energy+=2;break
    case '支援':for(const i of lanes)if(i!==lane)next.power[i]++;break
    case '连携':if(linked(setup,p,side,c))base+=3;break
    case '强化':if(p.power[lane]>0)base+=2;break
  }
  if(draw)next.publicSize=next.hand.length
  next.power[lane]+=base
  return [next,opponent]
}
function refill(p:Field,round:number):Field{
  const n=Math.min(p.deck.length,Math.max(0,5-p.hand.length))
  return {...p,publicSize:p.hand.length+n,hand:p.hand.concat(p.deck.slice(0,n)),deck:p.deck.slice(n),energy:3+round+p.battery,spent:0,
    power:p.carry,carry:[0,0,0],battery:0,priorPlays:[...(p.priorPlays??[]),...p.recent],recent:p.played,played:[]}
}
export function apply(setup:Setup,board:Board,action:Action):Frame{
  if(!legal(setup,board,action))throw Error('当前无法执行这一步')
  const t=board.turn,u=other(t)
  const events:BattleEvent[]=[]
  const [p,q]=place(setup,t,board.state[t],board.state[u],action,true,events)
  const detail=events.length?{effects:events}:{}
  const state:Pair<Field>=t===0?[p,q]:[q,p]
  if(p.spent<2||q.spent<2){
    return {...detail,board:{...board,state,turn:q.spent<2?u:t}}
  }
  const {round,focus}=board
  const [left,right]=state
  const award:Pair<number>=[earned(left.power,right.power,focus),earned(right.power,left.power,focus)]
  const totals:Pair<number>=[left.score+award[0],right.score+award[1]]
  const result:Result={round,focus,power:[left.power,right.power],award,totals}
  state[0]={...left,score:totals[0]};state[1]={...right,score:totals[1]}
  if(round===ROUNDS)return {...detail,board:{...board,state,over:true},result}
  state[0]=refill(state[0],round+1);state[1]=refill(state[1],round+1)
  return {...detail,board:{round:round+1,turn:round%2?other(setup.first):setup.first,focus:focusAt(setup.seed,round+1),over:false,state},result}
}
export function reconstruct(setup:Setup,steps:Step[]){
  const frames:Frame[]=[{board:begin(setup)}]
  for(const step of steps)frames.push(apply(setup,frames[frames.length-1].board,step))
  return frames
}
export const resultOf=(scores:Pair<number>)=>scores[0]===scores[1]?-1:scores[0]>scores[1]?0:1
export const scores=(b:Board):Pair<number>=>[b.state[0].score,b.state[1].score]
export function describe(s:Setup,t:Side,a:Action){
  return a.token===-1?'结束本轮':s.sides[t].tokens[a.token].name+' → '+SITES[a.lane]
}
