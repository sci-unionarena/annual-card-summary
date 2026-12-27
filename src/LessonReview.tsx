import {useEffect,useMemo,useState} from 'react'
import {ChevronDown,GraduationCap} from 'lucide-react'
import {describe,sameAction,type Action,type Frame,type Setup,type Step} from './battle.ts'
import type {Lesson} from './coach.ts'
import {reviewLessons,type LessonComparison,type LessonTrial} from './lessonReview.ts'
import './lessonReview.css'

type Props={setup:Setup;frames:Frame[];steps:Step[];index:number;lessons:Lesson[];pin:(i:number,a?:Action)=>void}
const sign=(n:number)=>n>0?'+'+n:String(n)
const label={exact:'同局面命中',similar:'相似偏好生效',none:'无候选加减分',unavailable:'同局面指令不可用'}

function TrialList({row,view}:{row:LessonComparison;view:(a:Action)=>string}){
  const [result,setResult]=useState<{n:number;items:LessonTrial[]}>({n:0,items:[]})
  useEffect(()=>{
    const trials=row.trials(),items:LessonTrial[]=[]
    let n=0,stopped=false
    const run=()=>{
      if(stopped)return
      const start=performance.now()
      do{
        const next=trials.next()
        if(next.done)break
        n++
        if(next.value.changed)items.push(next.value)
      }while(n<row.trialCount&&performance.now()-start<12)
      setResult({n,items:[...items]})
      if(n<row.trialCount)requestAnimationFrame(run)
    }
    run()
    return ()=>{stopped=true}
  },[row])
  return <div className="lr-trials">
    <small>每次只忽略一条指导，其余记录重新计算权重。{row.exact?'同局面只优先采用最新一条，因此只需核对该条。':''}原记录保留。</small>
    <p role="status">{result.n<row.trialCount?'核对中 '+result.n+' / '+row.trialCount:
      result.items.length?'有 '+result.items.length+' 条指导单独去掉会改变首选。':'单独去掉任一条都不改变首选。多条指导可能相互替代或共同生效。'}</p>
    {result.items.map(({index,lesson:l,without})=><div key={index}>
      <b>指导 #{index+1} · {l.name} · 第 {l.round} 轮</b>
      <small>{l.from} → {l.to}{l.note?'　「'+l.note+'」':''}</small>
      <span>忽略该条会首选「{view(without.a)}」</span>
    </div>)}
  </div>
}

function ReviewBody({setup,frames,steps,index,lessons,pin}:Props){
  const rows=useMemo(()=>frames.slice(0,-1).map(f=>reviewLessons(setup,f.board,lessons)),[setup,frames,lessons])
  const row=rows[index],side=frames[index].board.turn
  const view=(a:Action)=>describe(setup,side,a)
  const [check,setCheck]=useState<LessonComparison|null>(null)
  const changed=rows.filter(r=>r.changed).length
  const hits=rows.filter(r=>r.affected>0).length
  const focus=rows.flatMap((r,i)=>r.affected||r.exact?[i]:[])
  return <div className="lr-body">
    <p>按原局的{setup.thinking?'深思':'标准'}策略逐步重算，固定行动前的可见局面。对照时启用当前最近 {row.count} 条指导，可包含后来保存的纠正。历史推荐和分支推演保持原样。</p>
    <b>共 {rows.length} 步 · {hits} 步有指导加减分 · {changed} 步首选改变</b>
    {!!focus.length&&<div className="lr-locate" aria-label="定位指导生效步骤">{focus.map(i=>
      <button type="button" key={i} data-changed={rows[i].changed} aria-pressed={i===index}
        onClick={()=>pin(i)}>第 {i+1} 步 · {frames[i].board.turn?'B':'A'} 方{rows[i].changed?' · 改选':''}</button>)}</div>}
    <p>第 {index+1} 步 · {side?'B':'A'} 方 · {label[row.hit]} · {row.changed?'首选改变':'首选相同'}</p>
    <div className="lr-sides">{[row.before,row.after].map((advice,i)=>
      <div key={i}>
        <small>{i?'启用当前指导':'关闭指导'}</small>
        <b>{view(advice.a)}</b>
        <small>即时净分变化 {sign(advice.change)}　{sameAction(steps[index],advice.a)?'与实际行动相同':
          <button className="prism-text" type="button" onClick={()=>pin(index,advice.a)}>带入改走</button>}</small>
      </div>)}</div>
    {row.exact&&<p>同局面最新指导　{row.exact.from} → {row.exact.to}{row.exact.note?'　「'+row.exact.note+'」':''}</p>}
    {row.affected>0&&<>
      <button type="button" className="prism-text lr-check" aria-expanded={check===row}
        onClick={()=>setCheck(check===row?null:row)}>{check===row?'收起逐条核对':'逐条核对哪些指导改变了首选'}</button>
      {check===row&&<TrialList row={row} view={view}/>}
    </>}
  </div>
}

export function LessonReview(props:Props){
  const [open,toggle]=useState(false)
  return <section className="lr-panel" aria-label="指导前后对照">
    <button type="button" className="lr-toggle" aria-expanded={open} onClick={()=>toggle(!open)}>
      <GraduationCap size={17}/><b>指导前后对照</b><small>{Math.min(props.lessons.length,180)} 条指导</small><ChevronDown size={16}/>
    </button>
    {open&&(props.lessons.length?<ReviewBody {...props}/>:<p>选一个不同走法，点下方「保存这步指导」，即可比较 AI 的选择变化。</p>)}
  </section>
}
