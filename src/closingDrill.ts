import {awardAt,choices,earned,lanes,other,place,reconstruct,ROUNDS,sameAction,type Action,type Board,type RecordGame,type Setup} from './battle.ts'
import {simulationView} from './decisionLab.ts'

// No continuation policy, hidden information or future score is needed.
// Only pose exercises in which EVERY legal choice immediately ends the game.
export function solveClosing(s:Setup,b:Board){
  if(b.over||b.round!==ROUNDS||b.state[b.turn].spent!==1||b.state[other(b.turn)].spent!==2)return null
  const {policy,board}=simulationView(s,b)
  const actor=board.turn,p=board.state[actor],q=board.state[other(actor)]
  const options=choices(policy,board).map(a=>{
    const [x,y]=place(policy,actor,p,q,a,false)
    const own=x.score+earned(x.power,y.power,b.focus),rival=y.score+earned(y.power,x.power,b.focus)
    const lanesWon=lanes.map(i=>Math.sign(x.power[i]-y.power[i])*awardAt(board,i))
    return {a,own,rival,margin:own-rival,lanesWon}
  })
  const best=Math.max(...options.map(o=>o.margin))
  if(options.every(x=>x.margin===best))return null
  const preferred=options.filter(o=>o.margin===best)
  return {actor,board,policy,options,best,preferred,answer:(a:Action)=>options.find(o=>sameAction(o.a,a))}
}
export function closingQuestion(game:RecordGame){
  const index=game.steps.length-1
  if(index<1)return null
  const b=reconstruct(game.setup,game.steps.slice(0,index)).at(-1)!.board
  const solution=solveClosing(game.setup,b)
  if(!solution)return null
  const original=solution.answer(game.steps[index])
  if(!original)return null
  return {solution,original,index,game}
}
export type Question=NonNullable<ReturnType<typeof closingQuestion>>
export function closingSet(games:RecordGame[],max=12){
  const seen=new Set(),rows:Question[]=[]
  for(const game of games.slice(0,120)){
    let row
    try{row=closingQuestion(game)}catch{continue}
    if(!row)continue
    const {board,actor,policy}=row.solution
    const p=board.state[actor],q=board.state[other(actor)]
    const id=JSON.stringify([policy.sides[actor].origin,board.focus,p.score,q.score,p.energy,p.power,q.power,
      p.hand.map(t=>policy.sides[actor].tokens[t].key).sort(),row.solution.options.map(o=>o.margin)])
    if(seen.has(id))continue
    seen.add(id)
    rows.push(row)
    if(rows.length>=max)break
  }
  return rows
}

// Answers are local to one pass. A retry carries just the previous loss, so
// no move is selected or revealed before the player answers again.
export function freshDrill(tasks:Question[]){
  return {round:1,at:0,firstHits:0,queue:tasks.map((_,task)=>({task,previousLoss:0})),
    answers:[] as {a:Action;loss:number}[]}
}
export type Drill=ReturnType<typeof freshDrill>
export type DrillEvent=Action|'next'|'retry'|'reset'
export function drillStats(tasks:Question[],state:Drill){
  const {answers,queue,firstHits}=state
  const misses=answers.flatMap(({loss},i)=>loss?[{task:queue[i].task,previousLoss:loss}]:[])
    .sort((a,b)=>b.previousLoss-a.previousLoss)
  const hits=answers.length-misses.length
  const solved=tasks.length-queue.length+hits
  return {hits,misses,solved,corrected:solved-firstHits,done:answers.length===queue.length}
}
export function drillStep(tasks:Question[],state:Drill,event:DrillEvent):Drill{
  const {answers,queue,at,round,firstHits}=state
  if(event==='reset')return freshDrill(tasks)
  if(event==='next')return answers[at]&&at+1<queue.length?{...state,at:at+1}:state
  if(event==='retry'){
    const {done,misses}=drillStats(tasks,state)
    return done&&misses.length?{round:round+1,queue:misses,at:0,firstHits,answers:[]}:state
  }
  if(answers[at]||!queue[at])return state
  const s=tasks[queue[at].task].solution
  const choice=s.answer(event)
  if(!choice)return state
  const loss=s.best-choice.margin
  return {...state,firstHits:firstHits+Number(round===1&&!loss),answers:[...answers,{a:choice.a,loss}]}
}
