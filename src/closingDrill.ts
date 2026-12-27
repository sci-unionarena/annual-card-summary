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
