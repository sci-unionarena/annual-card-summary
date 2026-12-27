import {apply,begin,ROUNDS,scores,type Setup,type Step,type RecordGame,type Board,type MoveTrace,type TraceRow} from './battle.ts'
import {rank,type Advice,type Lesson} from './policy.ts'
import {tacticalRank} from './tactical.ts'
export {rank,lesson,type Lesson,type Advice} from './policy.ts'

export function decide(s:Setup,b:Board,examples:Lesson[]=[]){
  return (s.thinking?tacticalRank:rank)(s,b,examples,true)
}
export function decisionTrace(s:Setup,ranking:Advice[]):MoveTrace{
  if(!ranking.length)throw Error('无可记录的候选')
  const top=ranking.slice(0,3).map(({a,score,bias,change}):TraceRow=>[
    a.token,a.lane,Math.round(score*1000)||0,Math.round(bias*1000)||0,change
  ])
  return {v:1,strategy:s.thinking?'deep':'standard',count:ranking.length,top,reason:ranking[0].reason.slice(0,500)}
}
export function autoDecision(s:Setup,b:Board,examples:Lesson[]):Step{
  const ranking=decide(s,b,examples)
  const best=ranking[0]
  return {...best.a,by:'ai',trained:best.bias>.01,trace:decisionTrace(s,ranking)}
}
export function simulate(s:Setup,id:string,examples:Lesson[]=[],date=Date.now()):RecordGame{
  const steps:Step[]=[]
  let b=begin(s)
  while(!b.over){
    const step=autoDecision(s,b,examples)
    steps.push(step)
    b=apply(s,b,step).board
    if(steps.length>ROUNDS*4)throw Error('行动上限异常')
  }
  return {id,date,setup:s,steps,score:scores(b)}
}
