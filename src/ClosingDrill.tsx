import {useMemo,useRef,useState} from 'react'
import {ChevronDown,ChevronRight,Target} from 'lucide-react'
import {closingSet,drillStats,drillStep,freshDrill,type Drill,type DrillEvent,type Question} from './closingDrill.ts'
import {actionKey,awardAt,describe,lanes,linked,other,PASS,sameAction,SITES,type Action,type RecordGame} from './battle.ts'
import {effectName,effectText} from './battleFx.ts'
import './closingDrill.css'
import './drillReview.css'

type Props={games:RecordGame[];watch:(g:RecordGame,at?:number)=>void}
const sign=(n:number)=>n>0?'+'+n:n.toString()
// Keep a session while its source records are mounted, including replay detours.
// Neither the saved match nor the player's coaching preferences are updated.
const sessions=new WeakMap<RecordGame,Map<string,Drill>>()
export function ClosingDrill({games,watch}:Props){
  const [open,toggle]=useState(false)
  const tasks=useMemo(()=>open?closingSet(games):[],[open,games])
  const batch=JSON.stringify(tasks.map(t=>t.game.id))
  return <section className="cd-panel">
    <button aria-expanded={open} onClick={()=>toggle(!open)} className="cd-head"><Target size={18}/><b>残局练习</b><small>最后一步怎么走？</small><ChevronDown size={17}/></button>
    {open&&(tasks.length?<Session key={batch} batch={batch} tasks={tasks} watch={watch}/>:
      <p>最近 120 局内没有合适的残局。试试放宽筛选或先跑 10 局 AI 自对弈。</p>)}
  </section>
}

function Session({tasks,watch,batch}:{tasks:Question[];watch:Props['watch'];batch:string}){
  const source=tasks[0].game
  const [state,save]=useState(()=>sessions.get(source)?.get(batch)??freshDrill(tasks))
  const heading=useRef<HTMLDivElement>(null)
  const {at,queue,answers,round,firstHits}=state
  const {task,previousLoss}=queue[at]
  const {solution:s,original,index,game}=tasks[task]
  const {actor:t,policy,board:b}=s,p=b.state[t],q=b.state[other(t)]
  const played=answers[at]?.a,selected=played&&s.answer(played)
  const {hits,corrected,misses,solved,done}=drillStats(tasks,state)
  const best=s.preferred[0]
  const act=(event:DrillEvent)=>{
    const next=drillStep(tasks,state,event)
    const cache=sessions.get(source)??new Map<string,Drill>()
    cache.set(batch,next)
    sessions.set(source,cache)
    save(next)
    if(typeof event==='string')requestAnimationFrame(()=>{
      heading.current?.focus({preventScroll:true})
      heading.current?.scrollIntoView({block:'start'})
    })
  }
  const button=(a:Action,text:string)=>{
    const row=s.answer(a)!
    const active=!!played&&sameAction(played,a)
    return <button type="button" key={actionKey(a)} className="cd-move" disabled={!!played} aria-label={describe(policy,t,a)}
      aria-pressed={active} data-optimal={!!played&&row.margin===s.best} onClick={()=>act(a)}>
      {text}{played&&<span>{sign(row.margin)}</span>}
    </button>
  }
  return <div className="cd-body">
    <div className="cd-status" tabIndex={-1} ref={heading}>
      <strong>{round>1?'错题重练 '+(round-1)+' · ':''}第 {at+1} / {queue.length} 题</strong>
      <span>本轮最优 {hits} / {answers.length}　累计答对 {solved} / {tasks.length}</span>
    </div>
    <p>你是本局 {t?'B':'A'} 方。对手已结束行动，选出能让终局净分最高的一手。{s.options.length} 种选择，含提前结束。</p>
    <div className="cd-board">
      <div>轮前比分<b>{p.score} ∶ {q.score}</b><small>你 ∶ 对手</small></div>
      {lanes.map(i=><div data-focus={b.focus===i} key={i}>{SITES[i]} · {awardAt(b,i)} 分<b>{p.power[i]} ∶ {q.power[i]}</b><small>当前战力</small></div>)}
    </div>
    <small>剩余 {p.energy} 能量 · 仅显示能打出的不同单位。战力相等时双方均不得分。</small>
    {[...new Set(p.hand)].map(id=>{
      const u=policy.sides[t].tokens[id]
      return u.cost<=p.energy&&<div className="cd-unit" key={id}>
        <div><strong>{u.name} · 战力 {u.power}</strong><small>{effectName(u)}　{!u.fx?.length&&u.skill==='连携'?(linked(policy,p,t,u)?'已满足条件，额外增加 3 点。':'当前没有共同特征，不加战力。'):effectText(u)}</small></div>
        <div>{lanes.map(i=>button({token:id,lane:i},SITES[i]))}</div>
      </div>
    })}
    <div className="cd-footer">{button(PASS,'结束本轮')}<small>{played?'数字表示终局净分，绿色为最优选择。':'点选战线即可揭晓。进度暂存于本页，答题不会改动战绩或指导记录。'}</small></div>
    {selected&&<div className="cd-result" role="status">
      <strong>{selected.margin===s.best?'选到了最优走法':'还能多争取 '+(s.best-selected.margin)+' 分净优势'} · {selected.own} ∶ {selected.rival}</strong>
      <p>原局采用「{describe(policy,t,original.a)}」，净分 {sign(original.margin)}。最优走法有 {s.preferred.length} 种。</p>
      <p>以「{describe(policy,t,best.a)}」为例，三路分别贡献 {best.lanesWon.map(sign).join('、')}，终局 {best.own} ∶ {best.rival}。</p>
      {selected.margin<s.best&&<>
        <p>各路净分对照，从你的走法到最优示例</p>
        <div className="cd-lane-diff">{lanes.map(i=>{
          const from=selected.lanesWon[i],to=best.lanesWon[i],gain=to-from
          return <div key={i} data-gain={Math.sign(gain)}><small>{SITES[i]} {gain?sign(gain):'不变'}</small><b>{sign(from)} → {sign(to)}</b></div>
        })}</div>
      </>}
      {round>1&&<p>这题上次与最优相差 {previousLoss} 分，本次相差 {answers[at].loss} 分。</p>}
      {done&&<div className="cd-summary">
        <b>首次答对 {firstHits} 题 · 已纠正 {corrected} 题 · 待重练 {misses.length} 题</b>
        <small>{misses.length?'重练时先做净分损失最大的题，答对的题会自动移出。':'本组 '+tasks.length+' 题都已选到最优走法。'}</small>
      </div>}
      <div className="cd-footer">
        <button className="prism-text" onClick={()=>watch(game,index+1)}>回看原局与决策</button>
        {done?<><button className="btn subtle" onClick={()=>act('reset')}>重新练习</button>
          {misses.length>0&&<button className="btn primary" onClick={()=>act('retry')}>只练错题（{misses.length}）<ChevronRight size={15}/></button>}</>:
          <button className="btn primary" onClick={()=>act('next')}>下一题<ChevronRight size={15}/></button>}
      </div>
    </div>}
  </div>
}
