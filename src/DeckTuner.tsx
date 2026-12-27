import {useMemo,useRef,useState,type CSSProperties} from 'react'
import {ArrowDown,ArrowUp,Check,ChevronDown,Minus,Plus,RotateCcw,Search,Undo2,X} from 'lucide-react'
import {clean,change,displayId,HUES,limitOf,tally,validate,type Card,type Deck,type Work} from './cards.ts'
import {cardModel} from './model.ts'
import {db,useApp} from './state.tsx'
import {evidenceFor,rawText} from './evidence.ts'
import type {Plan} from './engines.ts'
import {exactDraw,exactPanel,printChance,type Groups} from './exact.ts'
import {PrintedText,RaidPair} from './PrintedFacts.tsx'
import {LastCard} from './LastCard.tsx'
import {Adviser} from './Adviser.tsx'
import {lookupNote} from './lookupNotes.ts'
import {LookupPanel} from './LookupPanel.tsx'
import './tune.css'

function CopyComparison({qty,cap,draw,pick}:{qty:number;cap:number;draw:number;pick:(n:number)=>void}){
  if(!cap)return null
  return <div className="copy-comparison">
    <b>放几张更合适？</b>
    <p>假设主卡固定 50 张，抽 {draw} 张。下表只计算这一个卡号，点一行可改数量，其他卡需自行调整。</p>
    <div><span>数量</span><span>至少 1 张</span><span>至少 2 张</span><span>可换一次 ≥ 1</span></div>
    {Array.from({length:cap},(_,i)=>{
      const n=i+1,one=exactDraw(50,n,0,draw),two=exactDraw(50,n,0,draw,2),retry=exactDraw(50,n,0,draw,1,0,true)
      return <button key={n} aria-label={'按 '+n+' 张调整此卡'} aria-pressed={n===qty} onClick={()=>pick(n)}>
        <b>{n} 张</b><span title={one?.fraction}>{printChance(one)}</span><span title={two?.fraction}>{printChance(two)}</span><span title={retry?.fraction}>{printChance(retry)}</span>
      </button>
    })}
  </div>
}
function preset(base:Deck,p:Plan){
  const first=p.pairs.find(v=>base.cards[v.from.id]&&base.cards[v.to.id])
  const a=first?.from??p.core.find(c=>base.cards[c.id])??p.stats?.entries[0]?.card
  const b=first?.to
  return {a:a?[a.id]:[],b:b?[b.id]:[],minA:1,minB:1,draw:7,retry:false}
}
export function useTune(p:Plan){
  const base=p.deck
  const key=base?'deck-tune-v1/'+JSON.stringify([base.series,base.format,p.profile,p.key,base.cards]):''
  const [list,setList]=useState<Deck[]>(()=>{
    if(!base)return []
    try{
      const saved=JSON.parse(sessionStorage.getItem(key)||'null')
      if(!saved||typeof saved!=='object'||Array.isArray(saved))return [base]
      let tmp=base
      for(const id of new Set([...Object.keys(base.cards),...Object.keys(saved)])){
        const c=db.byId.get(id),qty=saved[id]??0
        if(!c||c.series!==base.series||!Number.isInteger(qty)||qty<0||qty>limitOf(c,base.format))return [base]
        tmp=change(tmp,c,qty-(tmp.cards[id]??0))
      }
      return [base,tmp]
    }catch{return [base]}
  })
  const [groups,group]=useState<Groups>(()=>base?preset(base,p):{a:[],b:[],draw:7,minA:1,minB:1,retry:false})
  const update=(values:Deck[])=>{
    setList(values.slice(-70))
    try{
      if(values.length>1)sessionStorage.setItem(key,JSON.stringify(values.at(-1)!.cards))
      else sessionStorage.removeItem(key)
    }catch{/* local edits remain in React state */}
  }
  const deck=list.at(-1)
  const changed=!!base&&!!deck&&[...new Set([...Object.keys(base.cards),...Object.keys(deck.cards)])].some(id=>base.cards[id]!==deck.cards[id])
  const draft=changed?{...deck!,name:(base!.name+' · 微调').slice(0,120)}:base
  function adjust(c:Card,n:number){
    if(!deck||c.series!==deck.series||!Number.isInteger(n)||n<0||n>limitOf(c,deck.format)||n===(deck.cards[c.id]??0))return
    update([...list,change(deck,c,n-(deck.cards[c.id]??0))])
  }
  return {deck:draft,groups,group,changed,adjust,swap:(next:Deck)=>{if(deck?.series===next.series&&!validate(db,next,true).length)update([...list,next])},undo:list.length>1?()=>update(list.slice(0,-1)):null,
    reset:()=>{if(base){update([base]);group(preset(base,p))}}}
}
type Edit=ReturnType<typeof useTune>
function Odds({base,deck,edit}:{base:Deck;deck:Deck;edit:Edit}){
  const {groups:g,group}=edit
  const set=(patch:Partial<Groups>)=>group({...g,...patch})
  const before=useMemo(()=>exactPanel(db,base,g),[base,g])
  const now=useMemo(()=>exactPanel(db,deck,g),[deck,g])
  const chosen=g.a.length+g.b.length
  const threshold=(name:'a'|'b')=>name==='a'?'minA':'minB'
  return <div className="tune-math">
    <div className="tune-odds" aria-live="polite">
      {(['start','triggers','custom'] as const).map((key,i)=>{
        const x=now[key],y=before[key]
        const delta=x&&y?(x.ratio-y.ratio)*100:0
        return <div key={key}><small>{['零费产能 ≥ 1','触发牌 ≥ 1',g.a.length&&g.b.length?'A 与 B 同时命中':'自选目标命中'][i]}</small>
          <strong>{printChance(x)}</strong><span>原 {printChance(y)}{Math.abs(delta)>.004&&<em className={delta>0?'up':'down'}>{delta>0?<ArrowUp size={11}/>:<ArrowDown size={11}/>}{Math.abs(delta).toFixed(2)} 点</em>}</span>
        </div>
      })}
    </div>
    <details className="tune-advanced">
      <summary>精确计算 · 抽 {g.draw} 张{g.retry?' · 可换一次':''}<span>A × {now.a}　B × {now.b}</span><ChevronDown size={15}/></summary>
      <div className="tune-sample">
        <label>抽取 <select value={g.draw} onChange={e=>set({draw:+e.target.value})}>
          {Array.from({length:25},(_,i)=><option key={i+1} value={i+1}>{i+1} 张</option>)}
        </select></label>
        <label className="tune-check"><input type="checkbox" checked={g.retry} onChange={e=>set({retry:e.target.checked})}/>未达标时搁置首手再抽一次</label>
      </div>
      {(['a','b'] as const).map(k=><div key={k} className="tune-group">
        <b>{k.toUpperCase()} 组</b><label>至少 <select aria-label={k.toUpperCase()+' 组门槛'} value={g[threshold(k)]} onChange={e=>set({[threshold(k)]:+e.target.value})}>
          {Array.from({length:25},(_,i)=><option key={i+1} value={i+1}>{i+1} 张</option>)}
        </select></label>
        {g[k].map(id=><button title={displayId(db.byId.get(id)!)} onClick={()=>set({[k]:g[k].filter(m=>m!==id)})} key={id}>{db.byId.get(id)?.name} × {deck.cards[id]||0}<X size={12}/></button>)}
        {!g[k].length&&<span>未选，不设条件</span>}
      </div>)}
      <p>用下方 A、B 按钮分组。组内按合计张数计算，两组同时选中时须一起达标。零费产能含任意颜色、消耗 1 AP 且产能大于零的非事件牌。</p>
      <p>按当前 {now.n} 张不放回抽取，各指标独立计算{g.retry?'，未达标时将第一手全部留在外面，抽第二手':''}。{!chosen?'请选择目标牌。':now.custom?'目标概率约分后为 '+now.custom.fraction+'。':'牌量不足以按当前设置抽取。'}</p>
      <button className="link" onClick={()=>set({a:[],b:[]})}>清空两组</button>
    </details>
  </div>
}
export function DeckTuner({w,p,edit}:{w:Work;p:Plan;edit:Edit}){
  const {deck,groups,group}=edit
  const base=p.deck!
  const d=deck!
  const stats=tally(db,d)
  const [term,search]=useState('')
  const [filter,setFilter]=useState<'牌表'|'候选'|'全卡池'>('牌表')
  const [focus,select]=useState('')
  const [limit,more]=useState(30)
  const {alert,launch}=useApp()
  const entry=useRef<HTMLInputElement>(null)
  const listTools=useRef<HTMLDivElement>(null)
  const [askNow,setAsk]=useState(0)
  const odds=useMemo(()=>exactPanel(db,d,groups),[d,groups])
  const jump=(target:'math'|'bot'|'plan',onCard=false)=>{
    const container=listTools.current?.closest('.lab-detail')
    if(!container)return
    const anchor=container.querySelector<HTMLElement>(target==='math'?'.tune-advanced':target==='bot'?'.tune-bot':'.lab-actions')
    if(target==='math'&&anchor)anchor.setAttribute('open','')
    if(target==='bot')setAsk(num=>(Math.abs(num)+1)*(onCard?-1:1))
    requestAnimationFrame(()=>anchor?.scrollIntoView({block:'start'}))
  }
  const issues=validate(db,d,true)
  const list=w.cards.filter(c=>{
    if(term.trim())return c.match.includes(clean(term))
    return filter==='全卡池'||(filter==='候选'?p.members.includes(c):!!(base.cards[c.id]||d.cards[c.id]))
  }).sort((a,b)=>a.cost-b.cost||a.id.localeCompare(b.id))
  const types=[stats.kinds.角色,stats.kinds.事件,stats.kinds.场地]
  const toggle=(c:Card,name:'a'|'b')=>{
    const opposite=name==='a'?'b':'a'
    group({...groups,[opposite]:groups[opposite].filter(id=>id!==c.id),[name]:groups[name].includes(c.id)?groups[name].filter(id=>id!==c.id):[...groups[name],c.id]})
  }
  return <div className="tuner">
    <div className="tune-title"><strong className={issues.length?'warn':''}>{stats.total} / 50</strong><span>角色 {types[0]}　事件 {types[1]}　场地 {types[2]}</span>
      <button className="tune-undo" disabled={!edit.undo} onClick={()=>edit.undo?.()}><Undo2 size={14}/>撤销</button>
      <button className="tune-undo" onClick={edit.reset}><RotateCcw size={14}/>还原</button>
    </div>
    {issues.length>0&&<p role="status" className="tune-error">{issues.join(' · ')}。调整完成后可保存或对局。</p>}
    {edit.changed&&!issues.length&&<div className="tune-compare">
      <span>已调整 {new Set([...Object.keys(d.cards),...Object.keys(base.cards)].filter(k=>d.cards[k]!==base.cards[k])).size} 种 · 与原配做同条件练习</span>
      <button className="link" onClick={()=>launch(d,'auto',base,true)}>微调版 vs 原方案 →</button>
    </div>}
    <Odds {...{base,edit}} deck={d}/>
    {stats.total===49&&<LastCard deck={d} base={base} groups={groups} p={p} add={c=>edit.adjust(c,(d.cards[c.id]||0)+1)}/>}
    <LookupPanel deck={d} plan={p} swap={edit.swap} locate={c=>{
      search('');setFilter('牌表');more(Math.max(30,Object.keys(d.cards).length+Object.keys(base.cards).length))
      select(c.id)
      requestAnimationFrame(()=>listTools.current?.closest('.tuner')?.querySelector('.tune-info')?.scrollIntoView({block:'center'}))
    }}/>
    <Adviser deck={d} base={base} groups={groups} forceOpen={askNow} focus={focus?db.byId.get(focus):undefined}/>
    <div className="tune-tools">
      <div className="tune-flex">{(['牌表','候选','全卡池'] as const).map(v=><button key={v} aria-pressed={filter===v&&!term.trim()} onClick={()=>{setFilter(v);search('');more(30)}}>{v}</button>)}</div>
      <label><Search size={15}/><input ref={entry} aria-label="搜索本作品卡牌" placeholder="搜本作品卡名、卡号或效果" value={term} onChange={e=>{search(e.target.value);more(30)}}/>
        {term&&<button aria-label="清空搜索" onClick={()=>{search('');entry.current?.focus()}}><X size={15}/></button>}
      </label>
    </div>
    <div className="tune-shortcuts" ref={listTools}>
      <button onClick={()=>jump('plan')} className={issues.length?'warn':''}>{stats.total} / 50 · 方案 ↑</button>
      <button onClick={()=>jump('math')}>精算 {printChance(odds.custom||odds.start)}</button>
      <button onClick={()=>jump('bot')}>问模型 ↑</button>
    </div>
    <div className="tune-line tune-labels"><span>费用 · 卡名　{list.length} 种</span><span>分组</span><span>原配</span><span>当前张数</span></div>
    <div className="tune-list">
      {!list.length&&<p>没有符合条件的卡，请试试其他关键词。</p>}
      {list.slice(0,limit).map(c=>{
        const qty=d.cards[c.id]||0,initial=base.cards[c.id]||0,max=limitOf(c,d.format)
        const m=cardModel(c),code=displayId(c)
        const detail=evidenceFor(c)?.detail
        const note=lookupNote(c)
        const reason=p.quality?.reasons[c.id]?.reasons
        return <div key={c.id} className={'tune-row'+(qty!==initial?' edited':'')} style={{'--tone':HUES[c.color]} as CSSProperties}>
          <div className="tune-line">
            <button className="tune-card" onClick={()=>select(focus===c.id?'':c.id)} aria-expanded={focus===c.id}>
              <span>{c.cost}</span><div><strong>{c.name}</strong><small>{code} · {c.kind}{c.trigger?' · '+c.trigger:''}</small></div>
            </button>
            <div className="tune-assign">{(['a','b'] as const).map(k=><button key={k} aria-label={code+' '+k.toUpperCase()+' 组'} aria-pressed={groups[k].includes(c.id)} onClick={()=>toggle(c,k)}>{k.toUpperCase()}</button>)}</div>
            <span className="tune-base">{initial}</span>
            <div className="tune-counter">
              <button aria-label={'减少 '+code} disabled={!qty} onClick={()=>edit.adjust(c,qty-1)}><Minus size={15}/></button>
              <select aria-label={code+' 当前张数'} value={qty} onChange={e=>edit.adjust(c,+e.target.value)}>
                {Array.from({length:max+1},(_,n)=><option value={n} key={n}>{n}</option>)}
              </select>
              <button aria-label={'增加 '+code} disabled={qty>=max} onClick={()=>edit.adjust(c,qty+1)}><Plus size={15}/></button>
            </div>
          </div>
          {focus===c.id&&<div className="tune-info">
            <b>{c.name} · {c.color}色 · {c.ap} AP · {c.bp} BP · 产能 {c.gen} · 上限 {max}</b>
            {reason?.length&&<p><Check size={13}/> 原方案选牌依据　{reason.join('，')}</p>}
            <p>特征　{c.traits.join(' / ')||'无'}　　标签　{m.roles.join(' / ')}</p>
            {c.reviewed&&c.effect&&<p>中文简析　{c.effect}</p>}
            {note&&<p className="look-reading"><b>检索解读 · {note.type}</b><br/>{note.text}</p>}
            <PrintedText title="正文" facts={evidenceFor(c)?.body} text={rawText(detail?.effect||c.effect||'')||(detail||c.reviewed?'无':'暂无原文')}/>
            <PrintedText title="触发" facts={evidenceFor(c)?.life} text={rawText(detail?.trigger||c.extraTrigger||'')||c.trigger||'无'}/>
            <RaidPair work={w} plan={p} swap={edit.swap} card={c} deck={d} size={stats.total} groups={groups} pick={g=>{group(g);jump('math')}}/>
            {detail&&<a className="link" target="_blank" rel="noreferrer" href={detail.url.replace('detail_iframe.php','detail.php')}>核对官网原文 ↗</a>}
            {m.supply?.note&&<p className="energy-source">{m.supply.note}</p>}
            {m.cautions.length>0&&<p>{m.cautions.join(' ')}</p>}
            <CopyComparison qty={qty} cap={max} draw={groups.draw} pick={n=>edit.adjust(c,n)}/>
            <button className="link" onClick={()=>jump('bot',true)}>询问大模型 · 此卡放几张合适？</button>
            {qty!==initial&&<button className="link" onClick={()=>{edit.adjust(c,initial);alert('已恢复原配数量')}}>还原此卡</button>}
          </div>}
        </div>
      })}
      {list.length>limit&&<button className="link" onClick={()=>more(limit+40)}>更多卡牌 · 余 {list.length-limit} 种</button>}
    </div>
  </div>
}
