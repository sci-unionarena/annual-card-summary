import {useMemo,useState} from 'react'
import {ChevronDown,ChevronRight,Target} from 'lucide-react'
import {closingSet,type Question} from './closingDrill.ts'
import {actionKey,awardAt,describe,instructions,lanes,linked,other,PASS,sameAction,SITES,type Action,type RecordGame} from './battle.ts'
import './closingDrill.css'

type Props={games:RecordGame[];watch:(g:RecordGame,at?:number)=>void}
const sign=(n:number)=>n>0?'+'+n:n.toString()
export function ClosingDrill({games,watch}:Props){
  const [open,toggle]=useState(false)
  const tasks=useMemo(()=>open?closingSet(games):[],[open,games])
  return <section className="cd-panel">
    <button aria-expanded={open} onClick={()=>toggle(!open)} className="cd-head"><Target size={18}/><b>残局练习</b><small>最后一步怎么走？</small><ChevronDown size={17}/></button>
    {open&&(tasks.length?<Session key={tasks.map(t=>t.game.id).join('|')} tasks={tasks} watch={watch}/>:
      <p>最近 120 局内没有合适的残局。试试放宽筛选或先跑 10 局 AI 自对弈。</p>)}
  </section>
}

function Session({tasks,watch}:{tasks:Question[];watch:Props['watch']}){
  const [idx,move]=useState(0)
  const [answers,save]=useState<Action[]>([])
  const {solution:s,original,index,game}=tasks[idx]
  const {actor:t,policy,board:b}=s,p=b.state[t],q=b.state[other(t)]
  const played=answers[idx],selected=played&&s.answer(played)
  const tried=answers.length
  const correct=answers.filter((a,i)=>tasks[i].solution.answer(a)?.margin===tasks[i].solution.best).length
  const best=s.preferred[0]
  const button=(a:Action,text:string)=>{
    const row=s.answer(a)!
    const active=!!played&&sameAction(played,a)
    return <button type="button" key={actionKey(a)} className="cd-move" disabled={!!played} aria-label={describe(policy,t,a)}
      aria-pressed={active} data-optimal={!!played&&row.margin===s.best} onClick={()=>save(xs=>[...xs,a])}>
      {text}{played&&<span>{sign(row.margin)}</span>}
    </button>
  }
  return <div className="cd-body">
    <div className="cd-status"><strong>第 {idx+1} / {tasks.length} 题</strong><span>最优选择 {correct} / {tried} 次</span></div>
    <p>你是本局 {t?'B':'A'} 方。对手已结束行动，选出能让终局净分最高的一手。{s.options.length} 种选择，含提前结束。</p>
    <div className="cd-board">
      <div>轮前比分<b>{p.score} ∶ {q.score}</b><small>你 ∶ 对手</small></div>
      {lanes.map(i=><div data-focus={b.focus===i} key={i}>{SITES[i]} · {awardAt(b,i)} 分<b>{p.power[i]} ∶ {q.power[i]}</b><small>当前战力</small></div>)}
    </div>
    <small>剩余 {p.energy} 能量 · 仅显示能打出的不同单位。战力相等时双方均不得分。</small>
    {[...new Set(p.hand)].map(id=>{
      const u=policy.sides[t].tokens[id]
      return u.cost<=p.energy&&<div className="cd-unit" key={id}>
        <div><strong>{u.name} · 战力 {u.power}</strong><small>{u.skill}　{u.skill==='连携'?(linked(policy,p,t,u)?'已满足条件，额外增加 3 点。':'当前没有共同特征，不加战力。'):instructions[u.skill]}</small></div>
        <div>{lanes.map(i=>button({token:id,lane:i},SITES[i]))}</div>
      </div>
    })}
    <div className="cd-footer">{button(PASS,'结束本轮')}<small>{played?'数字表示终局净分，绿色为并列最优选择。':'点选战线即可揭晓。答题不会改动战绩或指导记录。'}</small></div>
    {selected&&<div className="cd-result" role="status">
      <strong>{selected.margin===s.best?'选到了最优走法':'还能多争取 '+(s.best-selected.margin)+' 分净优势'} · {selected.own} ∶ {selected.rival}</strong>
      <p>原局采用「{describe(policy,t,original.a)}」，净分 {sign(original.margin)}。最优走法有 {s.preferred.length} 种。</p>
      <p>以「{describe(policy,t,best.a)}」为例，三路分别贡献 {best.lanesWon.map(sign).join('、')}，终局 {best.own} ∶ {best.rival}。</p>
      <div className="cd-footer">
        <button className="prism-text" onClick={()=>watch(game,index+1)}>回看原局与决策</button>
        {idx+1<tasks.length?<button className="btn primary" onClick={()=>move(idx+1)}>下一题<ChevronRight size={15}/></button>:
          <button className="btn subtle" onClick={()=>{save([]);move(0)}}>重新练习</button>}
      </div>
    </div>}
  </div>
}
