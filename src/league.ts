import {RULE,STYLES,seats,other,type Force,type Pair,type RecordGame,type Setup,type Style} from './battle.ts'
import {simulate,type Lesson} from './coach.ts'
import type {Deck,Catalog} from './cards.ts'

// A league consists entirely of ordinary, replayable training records. Its
// planned size and initial seed survive partial deletions in the batch ID.
export const MAX_TEAMS=6
export const CYCLES=[1,2,4] as const
export const MAX_GAMES=MAX_TEAMS*(MAX_TEAMS-1)*CYCLES.at(-1)!
type Config={seed:number;cycles:number;style:Style;trained:boolean;id:string}
type Series={size:number;cycles:number;seed:number;goal:number}
export type LeagueBatch={id:string;date:number;games:RecordGame[];plan:Series|null}
export type Fixture={teams:Pair<number>;setups:Pair<Setup>}
export type LeagueSchedule=Series&{id:string;forces:Force[];fixtures:Fixture[]}

export const gamesNeeded=(size:number,cycles:number)=>size*(size-1)*cycles
export const validSeed=(s:number)=>Number.isInteger(s)&&s>=0&&s<=0xffffffff
const identity=(origin:string,cards:[string,number][])=>JSON.stringify([origin,cards.sort(([a],[b])=>a<b?-1:a>b?1:0)])
// AP cards, art selections and cosmetic renames cannot make another entrant.
export function leagueDeckKey(db:Catalog,d:Deck){
  return identity(d.series,Object.entries(d.cards).filter(([k])=>db.byId.get(k)?.kind!=='AP'))
}
const forceKey=(f:Force)=>identity(f.origin,f.tokens.map(t=>[t.key,t.count]))

function planFromId(id:string):Series|null{
  const m=/^league-([2-6])-([124])-(\d{1,10})-[a-z0-9._-]{1,40}$/i.exec(id)
  if(!m||!validSeed(+m[3]))return null
  return {size:+m[1],cycles:+m[2],seed:+m[3],goal:gamesNeeded(+m[1],+m[2])}
}

// Circle scheduling. Each team plays once per turn of the wheel, except the
// idle team for odd rosters. One pass through the wheel covers every pair.
function rotation(size:number){
  const wheel=Array.from({length:size+size%2},(_,i)=>i)
  const pairs:Pair<number>[]=[]
  for(let r=1;r<wheel.length;r++){
    for(let i=0;i<wheel.length/2;i++){
      const a=wheel[i],b=wheel[wheel.length-i-1]
      if(a<size&&b<size)pairs.push(a<b?[a,b]:[b,a])
    }
    wheel.splice(1,0,wheel.pop()!)
  }
  return pairs
}

export function scheduleLeague(forces:Force[],config:Config):LeagueSchedule{
  const size=forces.length,{cycles,style,trained,seed}=config
  if(size<2||size>MAX_TEAMS)throw Error('请选择 2 至 6 套牌组')
  if(new Set(forces.map(forceKey)).size!==size)throw Error('参赛牌组的 50 张主卡不能完全相同')
  if(!validSeed(seed))throw Error('种子应为 0 至 4294967295 的整数')
  if(!CYCLES.some(n=>n===cycles)||!STYLES.includes(style)||!/^[a-z0-9._-]{1,40}$/i.test(config.id))throw Error('循环赛设置无效')
  const id=['league',size,cycles,seed,config.id].join('-')
  const fixtures:Fixture[]=[]
  const pairs=rotation(size)
  for(let i=0;i<cycles;i++)for(const teams of pairs){
    // Preserve both seats and both decks' shuffle streams. Only the first
    // mover is reversed, since swapping the seats would change each draw.
    const setup:Setup={
      v:RULE,batch:id,seed:(seed+fixtures.length)>>>0,first:0,mode:'auto',
      sides:[forces[teams[0]],forces[teams[1]]],styles:[style,style],trained,
    }
    fixtures.push({teams,setups:[setup,{...setup,first:1}]})
  }
  return {id,size,cycles,seed,forces,fixtures,goal:fixtures.length*2}
}

export function playFixture(fixture:Fixture,lessons:Lesson[],makeID:()=>string):Pair<RecordGame>{
  const [a,b]=fixture.setups
  return [simulate(a,makeID(),lessons),simulate(b,makeID(),lessons)]
}

export function leagueHistory(records:RecordGame[]):LeagueBatch[]{
  const groups=new Map<string,LeagueBatch>()
  for(const g of records){
    const id=g.setup.batch
    if(g.setup.v!==RULE||g.setup.mode!=='auto'||!id?.startsWith('league-'))continue
    if(!groups.has(id))groups.set(id,{id,date:g.date,games:[],plan:planFromId(id)})
    const row=groups.get(id)!
    row.date=Math.max(row.date,g.date)
    row.games.push(g)
  }
  return [...groups.values()].sort((a,b)=>b.date-a.date||a.id.localeCompare(b.id))
}

const score=()=>({wins:0,draws:0,losses:0,played:0,delta:0,points:0})
type Score=ReturnType<typeof score>
function add(s:Score,margin:number){
  s.delta+=margin
  s.played++
  if(margin>0){s.wins++;s.points+=3}
  else if(margin<0)s.losses++
  else{s.draws++;s.points++}
}
function compare(a:Score,b:Score){
  return b.points-a.points||b.delta-a.delta||b.wins-a.wins
}
function entrant(force:Force,index:number){
  return {...score(),force,index,rank:0,first:score(),second:score(),versus:new Map<number,Score>()}
}
export type Standing=ReturnType<typeof entrant>
type Match={game:RecordGame;players:Pair<number>}

export function leagueResults(batch:LeagueBatch,roster:Force[]=[]){
  const {plan}=batch
  const teams:Standing[]=[]
  const slots=new Map<string,Standing>()
  function join(f:Force,index?:number){
    const key=forceKey(f)
    if(!slots.has(key)){
      let place=index??0
      while(teams.some(t=>t.index===place))place++
      const team=entrant(f,place)
      teams.push(team)
      slots.set(key,team)
    }
    return slots.get(key)!
  }
  roster.forEach(join)
  const wheel=plan?rotation(plan.size):[]
  const games=batch.games.slice().sort((a,b)=>b.date-a.date||b.setup.first-a.setup.first)
  const matches:Match[]=[]
  const seen=new Set<number>()
  let intact=!!plan&&plan.goal===games.length
  for(const game of games){
    const {sides,seed,first}=game.setup
    const index=(seed-(plan?.seed??0))>>>0
    const expected=plan?wheel[index%wheel.length]:undefined
    const key=index*2+first
    if(!plan||key>=plan.goal||seen.has(key))intact=false
    seen.add(key)
    const a=join(sides[0],expected?.[0]),b=join(sides[1],expected?.[1])
    if(a===b||expected&&(a.index!==expected[0]||b.index!==expected[1]))intact=false
    matches.push({game,players:[a.index,b.index]})
    const pair=[a,b]
    for(const seat of seats){
      const row=pair[seat],rival=pair[other(seat)].index
      if(!row.versus.has(rival))row.versus.set(rival,score())
      const margin=game.score[seat]-game.score[other(seat)]
      add(row,margin)
      add(row.versus.get(rival)!,margin)
      add(first===seat?row.first:row.second,margin)
    }
  }
  teams.sort((a,b)=>a.index-b.index)
  const board=teams.slice().sort(compare)
  board.forEach((team,i)=>{team.rank=i&&!compare(team,board[i-1])?board[i-1].rank:i+1})
  return {teams,board,matches,complete:intact&&teams.length===plan?.size}
}
