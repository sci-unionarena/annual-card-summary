import type {Field,Force,Frame,Token} from './battle.ts'
import {executable,linkedFx} from './battleFx.ts'
import './battleEffects.css'

export function compiledCount(f:Force){
  return f.tokens.reduce((n,t)=>n+(executable(t)?t.count:0),0)
}

export function EffectCount({force}:{force:Force}){
  const copies=compiledCount(force),types=force.tokens.filter(executable).length
  const ordinary=force.tokens.reduce((n,t)=>n+(t.fx?.[0]?.op==='defer'?t.count:0),0)
  const total=force.tokens.reduce((n,t)=>n+t.count,0)
  return <div className="fx-count">
    <span>卡文动作 <b>{copies} / {total} 张</b> · {types} 种</span>
    <small>基础技能 {total-copies-ordinary} 张{ordinary>0&&' · 仅部署 '+ordinary+' 张'}</small>
  </div>
}

// References are indices into the original force, not cards in the hand or
// remaining pile. Keep the roster separate from dynamic link eligibility.
export function EffectTargets({unit,force,owner}:{unit:Token;force:Force;owner?:Field}){
  const tokens=force.tokens
  return <>{unit.fx?.map((x,index)=>{
    if(x.op!=='link'&&x.op!=='search')return null
    const groups=x.op==='search'&&x.groups||[x.ids]
    const copies=x.ids.reduce((n,i)=>n+tokens[i].count,0)
    const title=x.op==='link'?'衔接底座':'检索目标'
    return <div key={index} className="fx-targets">
      {x.op==='link'&&owner&&<small>{linkedFx(x,owner)?'衔接已满足，本路 +'+x.n:'衔接未满足，本路没有额外加成'}</small>}
      {copies?<details>
        <summary>{title} · 原组 {x.ids.length} 种 / {copies} 张</summary>
        {groups.map((group,g)=><div key={g}>
          {groups.length>1&&<b>第 {g+1} 组</b>}
          {group.length?group.map(id=><small key={id}>{tokens[id].name}　{tokens[id].key} × {tokens[id].count}</small>):<small>该组无目标</small>}
        </div>)}
        <small>按原始投入展示。同一卡号可能属于多组，合计只数一次。</small>
      </details>:<small>组内没有匹配的{title}。</small>}
    </div>
  })}</>
}

// Only pass a force to expose identities for one's own hand or a review.
// Unlike the transcript, this view can show all physical slots in order.
export function StepEffects({events,label,show}:{events:Frame['effects'];label:string;show?:Force}){
  if(!events?.length)return null
  return <div className="fx-events">
    <b>{label}</b>
    <ol>{events.map((event,i)=><li key={i} data-op={event.op}>{event.text}
      {show&&!!event.cards?.length&&<details className="fx-slots">
        <summary>{event.op==='search'?'查看匹配和去向':'查看卡号'}</summary>
        {event.cards.map(({id,result},slot)=><div key={slot}>
          <span>{slot+1}. {show.tokens[id].name} · {show.tokens[id].key}</span><strong>{result}</strong>
        </div>)}
      </details>}
    </li>)}</ol>
  </div>
}

export function EffectSteps({frames,pos,jump}:{frames:Frame[];pos:number;jump:(n:number)=>void}){
  const steps=frames.flatMap((f,i)=>f.effects?.length?[i]:[])
  if(!steps.length)return null
  const prev=steps.filter(n=>n<pos).at(-1),next=steps.find(n=>n>pos)
  return <div className="fx-seek">
    <span>卡效结算 · {steps.length} 步</span>
    <button type="button" aria-label="上一次卡效结算" disabled={prev===undefined} onClick={()=>prev!==undefined&&jump(prev)}>上一处</button>
    <button type="button" aria-label="下一次卡效结算" disabled={next===undefined} onClick={()=>next!==undefined&&jump(next)}>下一处</button>
  </div>
}
