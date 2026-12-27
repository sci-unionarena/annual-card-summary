import {
  actionKey,choices,earned,legal,other,place,sameAction,
  type Action,type Board,type Setup,type Step,type TraceRow
} from './battle.ts'
import {decisionTrace,rank} from './coach.ts'

export const traceAction=([token,lane]:TraceRow):Action=>({token,lane})
export function immediate(s:Setup,b:Board,a:Action){
  const side=b.turn
  // The displayed change measures the board now, never the next random draw.
  const p=b.state[side],q=b.state[other(side)]
  const [own,enemy]=place(s,side,p,q,a,false)
  const diff=earned(own.power,enemy.power,b.focus)-earned(enemy.power,own.power,b.focus)
    -earned(p.power,q.power,b.focus)+earned(q.power,p.power,b.focus)
  return {diff,energy:own.energy,power:own.power,rival:enemy.power}
}

// Historical notes are observations, not instructions to the rules engine.
// Check every displayed candidate against the board before the actual play.
export function verifyTrace(s:Setup,b:Board,step:Step){
  const log=step.trace
  if(log===undefined)return true
  if(!log||typeof log!=='object'||Array.isArray(log)||Object.keys(log).some(k=>!['v','strategy','count','reason','top'].includes(k)))return false
  if(log.v!==1||log.strategy!==(s.thinking?'deep':'standard')||log.count!==choices(s,b).length||
      typeof log.reason!=='string'||!log.reason.trim()||log.reason.length>500||
      !Array.isArray(log.top)||log.top.length!==Math.min(log.count,3)||!log.top.length)return false
  const seen=new Set<string>()
  let previous=Infinity
  for(const row of log.top){
    if(!Array.isArray(row)||row.length!==5||!row.every(Number.isSafeInteger))return false
    const [, ,points,bias,net]=row
    const a=traceAction(row),key=actionKey(a)
    if(!legal(s,b,a)||seen.has(key)||Math.abs(points)>2_000_000||
      (Math.abs(bias)>3800&&bias!==500000)||points>previous||net!==immediate(s,b,a).diff)return false
    previous=points;seen.add(key)
  }
  const best=traceAction(log.top[0])
  if(step.by==='coach')return !!step.proposed&&sameAction(step.proposed,best)
  return step.by==='human'||sameAction(step,best)
}
export function reviewStep(setup:Setup,b:Board,step:Step){
  const saved=!!step.trace&&verifyTrace(setup,b,step)
  const log=saved?step.trace!:decisionTrace({...setup,thinking:false},rank(setup,b,[]))
  return {saved,log,actual:immediate(setup,b,step),
    candidates:log.top.map(row=>{
      const a=traceAction(row)
      return {a,same:sameAction(a,step),score:row[2]/1000,bias:row[3]/1000,change:row[4]}
    })}
}
