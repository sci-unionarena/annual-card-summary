import {
  apply, choices, lanes, legal, other, reconstruct, sameAction, scores,
  type Action, type Board, type Field, type Force, type Pair, type RecordGame,
  type Result, type Setup, type Side, type Step,
} from './battle.ts'
import {rank,type Lesson} from './coach.ts'

// Records are stamped at completion. Only IDs made by makeID give us a
// conservative cutoff for training, before *any* move in the source game.
function priorLessons(game:RecordGame,lessons:Lesson[]):Lesson[]{
  if(!game.setup.trained)return []
  const match=/^([0-9a-z]{7,10})-[0-9a-z]{6}$/.exec(game.id)
  const start=match?parseInt(match[1],36):NaN
  if(!(start>0&&start<=game.date))return []
  return lessons.filter(l=>l.date<start).slice(0,180).map(l=>({
    id:'',name:'',note:'',from:'',to:'',date:0,
    position:l.position,round:l.round,second:l.second,energy:l.energy,
    defending:l.defending,before:l.before,after:l.after,
  }))
}

// The rules engine, never the decision policy, gets to resolve actual draws.
// Build a new view each turn, even when the same side can act twice in a row.
export function simulationView(setup:Setup,b:Board){
  const {round,turn,focus,over}=b
  function visibleField(i:Side):Field{
    const {energy,spent,score,power,carry,battery,recent,played}=b.state[i]
    return {energy,spent,score,power,carry,battery,recent,played,
      deck:[],hand:i===turn?b.state[i].hand:[]}
  }
  function visibleForce(i:Side):Force{
    const own=i===turn?setup.sides[i]:null
    return {label:'',series:'',custom:false,recipe:{},tokens:own?.tokens??[],origin:own?.origin??''}
  }
  const policy:Setup={v:setup.v,first:setup.first,styles:setup.styles,trained:setup.trained,
    mode:'auto',seed:0,sides:[visibleForce(0),visibleForce(1)]}
  const board:Board={round,turn,focus,over,state:[visibleField(0),visibleField(1)]}
  return {policy,board}
}

function finish(s:Setup,start:Board,first:Action,lessons:Lesson[]){
  const rounds:Result[]=[]
  let frame=apply(s,start,first)
  const terminal=frame.board.over
  while(true){
    if(frame.result)rounds.push(frame.result)
    if(frame.board.over)return {score:scores(frame.board),rounds,terminal}
    const {policy,board}=simulationView(s,frame.board)
    const move=rank(policy,board,lessons,false)[0].a
    frame=apply(s,frame.board,move)
  }
}

const net=(p:Pair<number>,side:Side)=>p[side]-p[other(side)]
function owner(result:Result,lane:number):Side|null{
  const gap=result.power[0][lane]-result.power[1][lane]
  return gap===0?null:gap>0?0:1
}

export function alternatives(setup:Setup,board:Board,original:Action){
  return choices(setup,board).filter(a=>!sameAction(a,original))
}

/** Zero-based index of the replaced step. Never replay the recorded suffix. */
export function compareDecision(game:RecordGame,index:number,replacement:Action,lessons:Lesson[]=[]){
  const {steps,setup}=game
  if(!Number.isInteger(index)||index<0||index>=steps.length)throw Error('请选择记录中的一步')
  const prefix=steps.slice(0,index)
  const board=reconstruct(setup,prefix).at(-1)!.board
  const original=steps[index]
  if(!legal(setup,board,replacement)||sameAction(original,replacement))throw Error('请改选其他合法行动')
  const prior=priorLessons(game,lessons)
  const base=finish(setup,board,original,prior)
  const variant=finish(setup,board,replacement,prior)
  const actor=board.turn
  const rounds=base.rounds.map((before,i)=>{
    // Action counts may differ. Both paths always settle the same rounds.
    const after=variant.rounds[i]
    const shifts=lanes.map(lane=>({
      lane,points:before.focus===lane?2:1,from:owner(before,lane),to:owner(after,lane),
    })).filter(s=>s.from!==s.to)
    return {round:before.round,before:before.award,after:after.award,shifts,
      delta:net(after.award,actor)-net(before.award,actor)}
  })
  // First largest absolute change in the acting side's round margin.
  const peak=rounds.reduce((a,b)=>Math.abs(b.delta)>Math.abs(a.delta)?b:a)
  const fork:Step[]=structuredClone(prefix)
  fork.push({token:replacement.token,lane:replacement.lane,by:'human'})
  return {actor,base,variant,rounds,turning:peak.delta?peak:null,fork,
    delta:net(variant.score,actor)-net(base.score,actor),lessonCount:prior.length}
}
