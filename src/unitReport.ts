import {
  earned,other,reconstruct,ROLES,ROUNDS,RULE,seats,
  type Force,type Frame,type RecordGame,type Side,type Token,type Triple,type Lane,
} from './battle.ts'
import {effectName,effectText,fxKey} from './battleFx.ts'

// Each outcome counts one seat, even when both players brought this list.
function outcomes(){return {n:0,wins:0,draws:0,losses:0}}
export type Outcomes=ReturnType<typeof outcomes>
function count(t:Outcomes,margin:number){
  t.n++
  if(margin>0)t.wins++
  else if(margin<0)t.losses++
  else t.draws++
}

type Sample={game:RecordGame;at:number;round:number;side:Side}
type Played=Sample&{swing:number}
type Held=Sample&{affordable:boolean;discarded:boolean}
export function tacticalName(t:Token,index:number){
  return (t.color==='全'?'星':t.color)+'·'+ROLES[t.skill]+' '+String(index+1).padStart(2,'0')
}
function unit(t:Token,index:number){
  return {
    key:t.key,name:tacticalName(t,index),color:t.color,cost:t.cost,skill:t.skill,copies:t.count,
    opening:0,seen:outcomes(),played:outcomes(),held:outcomes(),missed:outcomes(),affordableHeld:0,
    effectName:effectName(t),effectText:effectText(t),
    plays:0,left:0,discarded:0,best:null as Played|null,unused:null as Held|null,
  }
}
export type UnitResult=ReturnType<typeof unit>
function snapshot(f:Force){
  // Renames, local trait numbering and deck order may vary. Keep counts,
  // mapped abilities and the exact sets of members of each link tag.
  const tags=new Map<number,string[]>()
  const units=f.tokens.slice().sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)
  let size=0
  const mapped=units.map((t,i)=>{
    if((i>0&&units[i-1].key===t.key)||!Number.isInteger(t.count)||t.count<1)throw Error('单位快照无效')
    size+=t.count
    for(const tag of t.tags){
      if(!tags.has(tag))tags.set(tag,[])
      tags.get(tag)!.push(t.key)
    }
    return [t.key,t.count,t.cost,t.power,t.color,t.skill,fxKey(t,f.tokens)]
  })
  if(size!==50)throw Error('主卡数量异常')
  const counts=Object.keys(f.recipe).sort().map(k=>[k,f.recipe[k]])
  return JSON.stringify([f.origin,counts,mapped,[...tags.values()].map(v=>JSON.stringify(v)).sort()])
}

function deck(f:Force){
  return {name:f.label,series:f.series,total:outcomes(),games:0,mirrors:0,seeds:new Set<number>(),
    units:new Map(f.tokens.map((t,i)=>[t.key,unit(t,i)]))}
}
export type UnitDeck=ReturnType<typeof deck>
function margin(a:Triple,b:Triple,focus:Lane){
  return earned(a,b,focus)-earned(b,a,focus)
}

// This is only the change in provisional round points immediately before
// and after playing a unit. Use result.power when a turn closes a round.
function swing(frames:Frame[],at:number,side:Side){
  const {state,focus}=frames[at].board
  const next=frames[at+1],opp=other(side)
  const a=next.result?.power[side]??next.board.state[side].power
  const b=next.result?.power[opp]??next.board.state[opp].power
  return margin(a,b,focus)-margin(state[side].power,state[opp].power,focus)
}

function addSeat(row:UnitDeck,game:RecordGame,frames:Frame[],side:Side){
  const diff=game.score[side]-game.score[other(side)]
  count(row.total,diff)
  row.seeds.add(game.setup.seed)
  const tokens=game.setup.sides[side].tokens
  const uses=tokens.map(t=>({r:row.units.get(t.key)!,plays:0,remaining:0,discarded:0,discardAt:-1,last:-1,opportunity:-1}))
  const opening=frames[0].board.state[side].hand
  for(const token of new Set(opening))uses[token].r.opening++
  let discards=0
  for(let at=0;at<frames.length;at++){
    const b=frames[at].board,p=b.state[side]
    // A search or draw can immediately discard its prize. There may be no
    // frame in which that card is still visible or can legally be played.
    while(p.discard&&discards<p.discard.length){
      const use=uses[p.discard[discards++]]
      use.discarded++
      use.discardAt=at
    }
    const deciding=!b.over&&b.turn===side
    if(!deciding&&!b.over)continue
    for(const id of p.hand){
      const data=uses[id]
      if(b.over)data.remaining++
      if(deciding&&p.energy>=tokens[id].cost)data.opportunity=at
      if(deciding||data.last<0)data.last=at
    }
    if(!deciding)continue
    const id=game.steps[at].token
    if(id<0)continue
    const use=uses[id],r=use.r
    use.plays++
    const change=swing(frames,at,side)
    if(!r.best||change>r.best.swing||change===r.best.swing&&game.date>r.best.game.date){
      r.best={game,side,at,round:b.round,swing:change}
    }
  }
  // Physical copies entering hand end in one of three disjoint places.
  // Cards moved directly from deck to "out" have never entered the hand.
  for(const {r,plays,remaining,discarded,discardAt,last,opportunity} of uses){
    if(!plays&&!remaining&&!discarded){count(r.missed,diff);continue}
    count(r.seen,diff)
    r.plays+=plays
    r.left+=remaining
    r.discarded+=discarded
    if(plays){count(r.played,diff);continue}
    count(r.held,diff)
    const affordable=opportunity>=0
    if(affordable)r.affordableHeld++
    const showDiscard=!affordable&&!remaining&&discardAt>0
    const at=affordable?opportunity:showDiscard?discardAt:last
    if(!r.unused||(affordable&&!r.unused.affordable)||(r.unused.affordable===affordable&&game.date>r.unused.game.date)){
      r.unused={game,side,at,round:frames[showDiscard?at-1:at].board.round,affordable,discarded:showDiscard}
    }
  }
}

// The UI yields between batches. No replay frame arrays are retained.
export function unitAccumulator(){
  const cache=new WeakMap<Force,string>()
  const groups=new Map<string,UnitDeck>()
  let skipped=0
  function key(f:Force){
    if(!cache.has(f))cache.set(f,snapshot(f))
    return cache.get(f)!
  }
  function append(game:RecordGame){
    let frames:Frame[],keys:string[]
    try{
      const {setup,score,steps}=game
      if(setup.v!==RULE||steps.length>ROUNDS*4||setup.sides.length!==2)throw Error()
      keys=setup.sides.map(key)
      frames=reconstruct(setup,steps)
      const final=frames.at(-1)!.board
      if(!final.over||seats.some(i=>final.state[i].score!==score[i]))throw Error()
    }catch{skipped++;return}
    for(const i of seats){
      if(!groups.has(keys[i]))groups.set(keys[i],deck(game.setup.sides[i]))
      const row=groups.get(keys[i])!
      if(!i||keys[0]!==keys[1])row.games++
      else row.mirrors++
      addSeat(row,game,frames,i)
    }
  }
  return {append,finish:()=>({skipped,decks:[...groups.values()].sort((a,b)=>b.total.n-a.total.n)})}
}
export function analyzeUnits(games:RecordGame[]){
  const pass=unitAccumulator()
  for(const game of games)pass.append(game)
  return pass.finish()
}

export const unitOrders=['出场最多','持有未用最多','上手最多','卡号'] as const
export type UnitOrder=typeof unitOrders[number]
export function findUnits(d:UnitDeck,query:string,order:UnitOrder,display:(key:string)=>string=k=>k){
  const clean=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/[\s·・_-]/g,'')
  const terms=query.trim().split(/\s+/).map(clean).filter(Boolean)
  const whole=clean(query)
  const byName=terms.length>1&&Array.from(d.units.values()).some(u=>clean(u.name)===whole)
  const rows=Array.from(d.units.values()).filter(u=>{
    if(!terms.length)return true
    if(byName)return clean(u.name)===whole
    const text=clean([u.name,u.key,display(u.key),u.effectName,u.effectText].join('/'))
    return terms.every(t=>text.includes(t))
  })
  const value=(u:UnitResult)=>order==='出场最多'?u.played.n:order==='持有未用最多'?u.held.n:order==='上手最多'?u.seen.n:0
  return rows.sort((a,b)=>value(b)-value(a)||a.key.localeCompare(b.key))
}
