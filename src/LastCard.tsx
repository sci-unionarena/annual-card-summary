import {useMemo} from 'react'
import {Layers3,Plus} from 'lucide-react'
import {displayId,HUES,type Card,type Deck} from './cards.ts'
import {db} from './state.tsx'
import {mainGroups,printChance,type Groups} from './exact.ts'
import type {Plan} from './engines.ts'
import {lastCardOptions,type LastPanel} from './lastCard.ts'
import './lastCard.css'

type Props={deck:Deck;base:Deck;groups:Groups;p:Plan;add:(card:Card)=>void}

const metrics=['start','triggers','custom'] as const
function labels(g:Groups){
  const parts=[g.a.length?'A ≥ '+g.minA:'',g.b.length?'B ≥ '+g.minB:''].filter(Boolean)
  return ['零费产能 ≥ 1','触发牌 ≥ 1',parts.join(' 且 ')]
}

function OddsRow({panel,before,target}:{panel:LastPanel;before?:LastPanel;target:string}){
  return <div className="last-odds">
    {metrics.map((key,i)=>{
      const label=['零费产能','有触发',target][i]
      if(!label)return null
      const next=panel[key],prev=before?.[key]
      const diff=prev&&next?next.favorable*prev.total-prev.favorable*next.total:0n
      const dir=diff>0n?'up':diff<0n?'down':''
      return <span key={key} className={dir} title={next?.fraction}
        aria-label={label+' '+printChance(next)+(next?'，精确分数 '+next.fraction:'')}>
        <small>{label}</small>
        <b>{dir==='up'?'↑ ':dir==='down'?'↓ ':''}{printChance(next)}</b>
      </span>
    })}
  </div>
}

export function LastCard({deck,base,groups,p,add}:Props){
  const report=useMemo(()=>lastCardOptions(db,deck,base,groups,p),
    [deck.cards,deck.art,deck.series,deck.format,base.cards,base.series,groups,p])
  if(!report)return null
  const {before,legal,options,blocked,pool}=report
  const g=mainGroups(db,groups)
  const target=g.a.length&&g.b.length?'A、B 同时':g.a.length?'A 组命中':g.b.length?'B 组命中':''
  return <section className="last-card" aria-label="第 50 张主卡建议">
    <header>
      <strong><Layers3 size={16}/>第 50 张怎么选？</strong>
      {!blocked&&<span>本作品 {pool} 种主卡中，{legal} 种可补入</span>}
    </header>
    {blocked?<p role="status">{blocked}</p>:<>
      <p>抽 {g.draw} 张{g.retry?'，未达标可换一次':''}。箭头表示相对当前 49 张的概率变化。</p>
      <div className="last-line last-before">
        <span>当前 49 张</span><OddsRow panel={before} target={target}/>
      </div>
      {options.map(({card,after,route,reason,offColor})=>{
        const qty=deck.cards[card.id]??0,code=displayId(card)
        return <div key={card.id} className="last-line">
          <div className="last-copy">
            <div><em>{route}</em><strong>{card.name}</strong></div>
            <small>{code} · <span style={{color:HUES[card.color]}}>{card.color}{card.cost} 费</span> · {qty} → {qty+1} 张</small>
            <p>{reason}{offColor&&<span className="last-off">异色，需核对产能。</span>}</p>
          </div>
          <OddsRow panel={after} before={before} target={target}/>
          <button type="button" onClick={()=>add(card)} aria-label={'补入 '+code+' '+card.name+' 至 50 张'}><Plus size={14}/>补入</button>
        </div>
      })}
      <details className="last-fractions">
        <summary>查看精确分数</summary>
        {metrics.map((key,i)=>{
          const label=labels(g)[i]
          if(!label)return null
          return <div key={key}>
            <strong>{label}</strong>
            <p>当前 49 张<span>{before[key]?.fraction??'牌量不足'}</span></p>
            {options.map(({card,after})=><p key={card.id}>{displayId(card)}<span>{after[key]?.fraction??'—'}</span></p>)}
          </div>
        })}
      </details>
    </>}
  </section>
}
