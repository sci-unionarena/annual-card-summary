import {useMemo,useState} from 'react'
import {displayId,type Deck,type Card} from './cards.ts'
import {db} from './state.tsx'
import {printChance} from './exact.ts'
import type {Plan} from './engines.ts'
import {coverLookups,deckLookups,evaluateLookup,lookupOdds,lookupSwap,type Lookup} from './lookup.ts'
import './lookup.css'

type Props={deck:Deck;plan:Plan;swap:(next:Deck)=>void;locate:(c:Card)=>void}
function KnownCards({n,hits,rule}:{n:number;hits:number;rule:Lookup}){
  const [yes,setYes]=useState(0),[no,setNo]=useState(0)
  const odds=lookupOdds(n-yes-no,hits-yes,rule.draw,rule.take)
  const field=(label:string,max:number,v:number,update:(n:number)=>void)=>
    <label>{label}<select aria-label={displayId(rule.source)+' '+label} value={v} onChange={e=>update(+e.target.value)}>
      {Array.from({length:max+1},(_,i)=><option key={i} value={i}>{i}</option>)}
    </select></label>
  return <div className="look-known">
    <div>{field('另见目标',hits,yes,setYes)}{field('另见非目标',n-hits,no,setNo)}</div>
    <small>只扣除已知且不在牌库内的牌。改动牌组后重置。</small>
    {(yes+no)>0&&<p role="status">{odds?<>剩余 {odds.n} 张，目标 {odds.hits} 张。命中 <b>{printChance(odds.one)}</b>（{odds.one.fraction}）{rule.take>1&&<>，取满 {printChance(odds.full)}（{odds.full.fraction}）</>}</>:'余牌不足，无法按指定张数查看。'}</p>}
  </div>
}
function Breakdown({deck,plan,swap,locate,rule}:{rule:Lookup}&Props){
  const now=evaluateLookup(db,deck,rule)!
  const orig=evaluateLookup(db,plan.deck!,rule)
  const tip=useMemo(()=>lookupSwap(db,deck,rule,plan.core,plan.members),[deck,plan,rule])
  const {source,draw,take}=rule
  return <div className="look-breakdown">
    <p className="look-clause">{rule.clause}</p>
    <div className="look-numbers">
      <div><small>看 {draw} 张 · 至少 1 张</small><strong>{printChance(now.one)}</strong><small>{now.one.fraction}</small></div>
      {take>1&&<div><small>取满 {take} 张</small><strong>{printChance(now.full)}</strong><small>{now.full.fraction}</small></div>}
      <div><small>目标 / 剩余</small><strong>{now.hits} / {now.n}</strong><small>原配命中 {orig?printChance(orig.one):'未投入'}</small></div>
    </div>
    <p>目标明细 · 已扣除 1 张发动卡{rule.matches(source)?'，同号余牌可命中':''}</p>
    <div className="look-chips">
      {now.targets.map(({card,qty})=><button key={card.id} title={displayId(card)} onClick={()=>locate(card)}>
        {card.name} <small>{displayId(card)}</small> × {qty-Number(source.id===card.id)}
      </button>)}
      {!now.targets.length&&<span>本套牌没有对应目标</span>}
    </div>
    <button className="link" onClick={()=>locate(source)}>查看发动卡原文与张数 →</button>
    {tip&&<div className="look-tip">
      <b>多放 1 张目标　命中 {printChance(tip.result.one)}{take>1&&' · 取满 '+printChance(tip.result.full)}</b>
      <p>减 {tip.remove.name}（{displayId(tip.remove)}）1 张，加 {tip.add.name}（{displayId(tip.add)}）1 张。</p>
      <small>同色、同费、同类型，基础产能不减少。BP {tip.remove.bp} → {tip.add.bp}。其他联动可能变化。</small>
      <button onClick={()=>swap(tip.deck)} aria-label={displayId(source)+' 应用检索替换'}>应用替换</button>
    </div>}
    <KnownCards key={JSON.stringify(deck.cards)} n={now.n} hits={now.hits} rule={rule}/>
  </div>
}
export function LookupPanel(props:Props){
  const {deck,locate}=props
  const rows=useMemo(()=>deckLookups(db,deck),[deck])
  const variant=useMemo(()=>coverLookups(db,deck,props.plan.core,props.plan.members),[deck,props.plan])
  const [open,toggle]=useState(false)
  const [current,select]=useState('')
  if(!rows.length)return null
  const valid=rows.filter(x=>x.result).sort((a,b)=>a.result!.one.ratio-b.result!.one.ratio)
  const others=rows.filter(x=>!x.result)
  const active=valid.find(x=>x.card.id===current)??valid[0]
  return <div className="lookup">
    <button className="look-toggle" aria-expanded={open} onClick={()=>toggle(!open)}>
      <b>检索命中率 · {valid.length} 种</b>
      <span>{variant?'有空检索 · 查看补强':valid.length?'最低 '+printChance(valid[0].result!.one):'查看卡文'} {open?'▴':'▾'}</span>
    </button>
    {open&&<>
      <p>假设已拿到 1 张发动卡，其余随机排列。按印刷名、特征和基础参数计算，不含变名、发动条件与后续弃牌。</p>
      {variant&&<div className="look-tip look-cover">
        <b>自动补强 · {variant.results.filter(r=>r.result.hits>0).length} 种检索从零目标变为有目标</b>
        {variant.results.map(({rule,result})=><p key={rule.source.id}>{displayId(rule.source)}　0% → {printChance(result.one)}（{result.hits} 张）</p>)}
        {[...new Set(variant.steps.map(s=>s.remove))].map(remove=>{
          const adds=variant.steps.filter(s=>s.remove===remove).map(s=>s.add)
          return <p key={remove.id}>减 {displayId(remove)} × {adds.length}　加 {[...new Set(adds)].map(c=>displayId(c)+' × '+adds.filter(a=>a===c).length).join('、')}</p>
        })}
        <small>同色替换，保留所有原卡号。体系张数变化 {variant.theme}，触发张数变化 {variant.triggered}，费用总和变化 {variant.cost}。对局表现需另作比较。</small>
        <button onClick={()=>props.swap(variant.deck)}>应用补强版 · 可撤销</button>
      </div>}
      <div className="look-list">{valid.map(({card,result})=>
        <button key={card.id} aria-pressed={card===active.card} onClick={()=>select(card.id)}>
          <span>{card.name} <small>{displayId(card)}</small></span><b>{printChance(result!.one)}</b>
        </button>)}</div>
      {active?.parsed.rule&&<Breakdown key={active.card.id} rule={active.parsed.rule} {...props}/>}
      {others.length>0&&<details>
        <summary>另有 {others.length} 种含查看与入手动作，单独列出</summary>
        {others.map(({card,parsed})=><button className="link" key={card.id} onClick={()=>locate(card)}>
          {displayId(card)} · {parsed.reason??'剩余张数不足'} ↗
        </button>)}
      </details>}
    </>}
  </div>
}
