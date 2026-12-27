import {useState} from 'react'
import {displayId,type Card,type Deck,type Work} from './cards.ts'
import {evidenceFor,type Evidence} from './evidence.ts'
import {indexWork} from './model.ts'
import {exactDraw,printChance,type Groups} from './exact.ts'
import {db} from './state.tsx'
import type {Plan} from './engines.ts'
import {raidRepair} from './raidRepair.ts'
import './printedFacts.css'

const names={timings:'时点',actions:'动作',costs:'代价',conditions:'条件',zones:'区域',limitations:'限制',keywords:'关键词'}
type TextProps={title:string;text:string;facts?:Evidence['body']}
export function PrintedText({title,text,facts}:TextProps){
  const [active,show]=useState<number|null>(null)
  const spans=facts?.evidence??[]
  const selected=active==null?null:spans[active]
  const points=Array.from(text)
  return <div className="pf-text">
    <p>{title}　{selected?<>{points.slice(0,selected.start).join('')}<mark>{points.slice(selected.start,selected.end).join('')}</mark>{points.slice(selected.end).join('')}</>:text}</p>
    {!!spans.length&&<details onToggle={e=>{if(!e.currentTarget.open)show(null)}}>
      <summary>{title}标注 · {spans.length} 处</summary>
      <div>{spans.map((item,i)=><button type="button" key={i} onClick={()=>show(active===i?null:i)} aria-pressed={i===active}
        title={points.slice(item.start,item.end).join('')}>
        <span>{names[item.field]}</span>{[item.scope,item.owner,item.label,item.optional?'可选':''].filter(Boolean).join(' · ')}
      </button>)}</div>
      <small>点选标签可定位原文。标注仅供检索，引述的效果可能有额外条件。</small>
    </details>}
  </div>
}

type PairProps={work:Work;card:Card;deck:Deck;size:number;groups:Groups;pick:(g:Groups)=>void;plan:Plan;swap:(d:Deck)=>void}
export function RaidPair({work,card,deck,size,groups,pick,plan,swap}:PairProps){
  const link=indexWork(work).groups.get(card)?.find(x=>x.kind==='突袭点名')
  if(!link)return null
  const selected=link.targets.filter(t=>deck.cards[t.id]>0)
  const a=deck.cards[card.id]||0,b=selected.reduce((n,t)=>n+deck.cards[t.id],0)
  const odds=exactDraw(size,a,b,groups.draw,1,1,groups.retry)
  const info=evidenceFor(card)?.raid
  const repair=a&&!b&&size===50?raidRepair(db,deck,card,plan):null
  return <div className="pf-pair">
    <strong>突袭与低费底座 · {a} 张搭配 {b} 张</strong>
    <p>{link.reason}　{info?.nameResolution?'异体字推断，待确认':info?'依据卡文点名':'依据本地文本识别，需复核'}</p>
    {!!selected.length&&<p>{selected.map(t=>displayId(t)+' × '+deck.cards[t.id]).join('　')}</p>}
    {a&&b?<><p>抽 {groups.draw} 张{groups.retry?'，未达标可换一次':''}，两组各至少 1 张 <b title={odds?.fraction}>{printChance(odds)}</b>。只算同时上手，不含费用和登场条件。</p>
      <button type="button" className="link" onClick={()=>pick({...groups,a:[card.id],b:selected.map(t=>t.id),minA:1,minB:1})}>用此组合替换 A、B 组并精算</button></>:
      <p>{a?'当前牌表未放入低费底座。':'先加入此卡，再计算组合概率。'}
        {!b&&!!link.targets.length&&'可查阅 '+link.targets.slice(0,5).map(displayId).join('、')+'。'}</p>}
    {repair&&<div className="pf-swap">
      <strong>可选调整 · 同色同费互换 {repair.qty} 张</strong>
      <p>减 {repair.remove.name}（{displayId(repair.remove)}）　加 {repair.add.name}（{displayId(repair.add)}）</p>
      <p>体系牌{repair.themeDelta?'变化 '+(repair.themeDelta>0?'+':'')+repair.themeDelta+' 张':'数量不变'}，触发 {repair.remove.trigger||'无'} → {repair.add.trigger||'无'}。按上方抽取设置，同时命中率变为 {printChance(exactDraw(size,a,repair.qty,groups.draw,1,1,groups.retry))}。</p>
      <button className="link" type="button" onClick={()=>swap(repair.deck)}>应用底座调整 · 可撤销</button>
    </div>}
  </div>
}
