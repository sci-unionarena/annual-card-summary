import {begin,apply,other,scores,ROUNDS,type Setup,type Step,type RecordGame} from './battle.ts'
import {autoDecision,type Lesson} from './coach.ts'

type Callbacks={
  id:()=>string;stopped:()=>boolean;publish:(pair:RecordGame[])=>Promise<void>
  yieldUI?:()=>Promise<void>;now?:()=>number
}
// Only publish complete pairs. A stop during the return game discards the
// unfinished comparison instead of treating one first player as two seats.
export async function pairedMatches(input:Setup,count:number,lessons:Lesson[],hooks:Callbacks){
  if(!Number.isInteger(count)||count<2||count>100||count%2||input.mode!=='auto'||!input.batch)
    throw Error('需要 2 至 100 局偶数批次')
  const pause=hooks.yieldUI??(()=>new Promise<void>(r=>setTimeout(r,0)))
  const now=hooks.now??(()=>performance.now())
  const teaching=lessons.slice(0,180)
  let finished=0
  for(let pair=0;pair<count/2;pair++){
    await pause()
    let resume=now()
    const games:RecordGame[]=[]
    for(const first of [input.first,other(input.first)]){
      const setup={...input,first,seed:(input.seed+pair)>>>0}
      const id=hooks.id(),steps:Step[]=[]
      let b=begin(setup)
      while(!b.over){
        if(now()-resume>14){await pause();resume=now()}
        if(hooks.stopped())return finished
        const step=autoDecision(setup,b,teaching)
        steps.push(step)
        if(steps.length>ROUNDS*4)throw Error('行动上限异常')
        b=apply(setup,b,step).board
      }
      games.unshift({id,date:Date.now(),setup,steps,score:scores(b)})
    }
    await hooks.publish(games)
    finished+=2
  }
  return finished
}
const gap=(g:RecordGame)=>g.score[0]-g.score[1]
const snapshot=(s:Setup)=>JSON.stringify([s.v,s.styles,!!s.thinking,s.trained,
  s.sides.map(f=>[f.origin,f.tokens.map(t=>[t.key,t.count,t.cost,t.power,t.skill,t.tags,t.fx])])])
export function pairSummary(games:RecordGame[]){
  if(!games.length||!games[0].setup.batch||games[0].setup.batch.startsWith('league-'))return null
  const example=games[0].setup,base=snapshot(example),seeds=new Map<number,RecordGame[]>()
  for(const g of games){
    const s=g.setup
    if(s.mode!=='auto'||s.batch!==example.batch||snapshot(s)!==base)return null
    if(!seeds.has(s.seed))seeds.set(s.seed,[])
    seeds.get(s.seed)!.push(g)
  }
  let a=0,tie=0,b=0,total=0,flips=0
  const pairs=[]
  for(const group of seeds.values()){
    if(group.length!==2||group[0].setup.first===group[1].setup.first)continue
    const [first,second]=group[0].setup.first===0?group:group.slice().reverse()
    const sum=gap(first)+gap(second)
    if(sum>0)a++
    else if(sum<0)b++
    else tie++
    if(gap(first)*gap(second)<0)flips++
    total+=sum
    pairs.push({first,second,sum})
  }
  const size=pairs.length
  pairs.sort((u,v)=>u.sum-v.sum||u.first.setup.seed-v.first.setup.seed)
  return {a,tie,b,size,flips,ignored:games.length-size*2,mean:size?total/(2*size):null,
    bottom:pairs.at(0),top:pairs.at(-1)}
}
