import {useEffect,useMemo,useState,type CSSProperties} from 'react'
import {ChevronDown,Layers3,Play,Search} from 'lucide-react'
import {db} from './state.tsx'
import {displayId,HUES} from './cards.ts'
import {SITES,type RecordGame} from './battle.ts'
import {fmtRate} from './arenaReport.ts'
import {
  findUnits,unitAccumulator,unitOrders,
  type Outcomes,type UnitDeck,type UnitOrder,type UnitResult,
} from './unitReport.ts'
import './unitReport.css'

type Props={games:RecordGame[];watch:(g:RecordGame,at?:number)=>void}
type Report=ReturnType<ReturnType<typeof unitAccumulator>['finish']>
const code=(key:string)=>{
  const card=db.byId.get(key)
  return card?displayId(card):key
}
const summary=(r:Outcomes)=>r.wins+' 胜 · '+r.draws+' 平 · '+r.losses+' 负'
const sideLabel=(s:number)=>s?'B 方':'A 方'
const ratio=(n:number,d:number)=>n+' / '+d

export function UnitReport({games,watch}:Props){
  const [open,expand]=useState(false)
  return <section className="ur-panel">
    <button className="ur-head" aria-expanded={open} onClick={()=>expand(!open)}>
      <Layers3 size={18}/><b>单卡对局表现</b><small>{games.length} 局 · 上手与出场</small><ChevronDown size={17}/>
    </button>
    {open&&<Compute games={games} watch={watch}/>}
  </section>
}

function Compute({games,watch}:Props){
  const [data,setData]=useState<{source:RecordGame[];report:Report}|null>(null)
  const [done,progress]=useState(0)
  useEffect(()=>{
    const run=unitAccumulator()
    let index=0
    function advance(){
      const until=performance.now()+10
      while(index<games.length){
        run.append(games[index++])
        if(performance.now()>=until)break
      }
      if(index===games.length)setData({source:games,report:run.finish()})
      else{
        progress(index)
        timer=window.setTimeout(advance,0)
      }
    }
    progress(0)
    const timerStart=games.length>80?60:0
    let timer=window.setTimeout(advance,timerStart)
    return ()=>window.clearTimeout(timer)
  },[games])
  return <div className="ur-body">
    {data?.source===games?<Results {...data.report} watch={watch}/>:
    <p role="status">正在还原对局 {Math.min(done,games.length)} / {games.length}</p>}
  </div>
}

function Results({decks,skipped,watch}:Report&Pick<Props,'watch'>){
  const [deck,setDeck]=useState<UnitDeck|null>(null)
  const [query,search]=useState('')
  const [order,sort]=useState<UnitOrder>(unitOrders[0])
  const filtered=useMemo(()=>decks.map((d,i)=>({d,i,items:findUnits(d,query,order,code)}))
    .filter(v=>v.items.length),[decks,query,order])
  const active=filtered.find(g=>g.d===deck)??filtered[0]
  const row=active?.d
  return <>
    {skipped>0&&<p className="ur-warn">{skipped} 局记录无法完整复原，已排除。</p>}
    {!!decks.length&&<>
      <div className="ur-filters">
        <label><Search size={15}/><input type="search" value={query} aria-label="查找卡号、战术名或技能"
          placeholder="卡号、战术名或技能" onChange={e=>search(e.target.value)}/></label>
        <select aria-label="单卡统计构筑" disabled={!active} value={active?.i??''} onChange={e=>setDeck(decks[Number(e.target.value)])}>
          {!active&&<option value="">无匹配构筑</option>}
          {filtered.map(({d,i})=><option key={i} value={i}>#{i+1}　{d.name} · {d.series} · {d.total.n} 次参赛</option>)}
        </select>
        <select aria-label="单卡统计排序" value={order} onChange={e=>sort(e.target.value as UnitOrder)}>
          {unitOrders.map(k=><option key={k}>{k}</option>)}
        </select>
      </div>
      {!active?<p>全部 {decks.length} 套构筑均无匹配单卡，请换个关键词。</p>:<>
        <div className="ur-sub">
          <b>{row.name}</b> · {row.series} · {row.games} 局{row.mirrors?'（其中 '+row.mirrors+' 局镜像对战）':''} · {row.total.n} 次参赛 · {summary(row.total)}
        </div>
        <p>上手率和出场率均按本构筑的参赛次数计算。上手包括刚拿到就弃置的牌，直接从牌库移出的牌不计。持有未用指上手后整局未打出该卡。展开单卡可看回放。</p>
        <p className="ur-note">{row.seeds.size} 个不同种子 · 同种子和镜像样本可能相关。对手、操作与局势都会影响战绩，不能据此判断单卡强弱。</p>
        <div className="ur-row ur-labels">
          <span>战术单位 · 投入</span><span>上手率</span><span>出场率</span><span>持有未用</span><span>出场胜 / 平 / 负</span>
        </div>
        <div className="ur-list" key={active.i}>
          {active.items.map(u=><Unit key={u.key} u={u} total={row.total.n} seeds={row.seeds.size} watch={watch}/>)}
        </div>
        <small className="ur-foot">按作品、卡号、数量与战术映射区分构筑。双方使用相同构筑时各计一次。统计仅含原创三路练习赛的主卡。</small>
      </>}
    </>}
  </>
}

function Unit({u,total,seeds,watch}:{u:UnitResult;total:number;seeds:number;watch:Props['watch']}){
  const {seen,played,held,missed,best,unused}=u
  const split=[['打出过',played],['持有未用',held],['未上手',missed]] as const
  const playedLane=best?SITES[best.game.steps[best.at].lane]:null
  return <details className="ur-unit" style={{'--ur-tone':HUES[u.color]} as CSSProperties}>
    <summary className="ur-row">
      <span className="ur-name"><b>{u.name} × {u.copies}</b><small>{code(u.key)} · {u.effectName}</small></span>
      <span>{fmtRate(seen.n,total)}<small>{ratio(seen.n,total)}</small></span>
      <span>{fmtRate(played.n,total)}<small>{ratio(played.n,total)}</small></span>
      <span>{held.n} 次<small>{u.affordableHeld} 次可打</small></span>
      <span className="ur-wdl">{played.n?played.wins+' / '+played.draws+' / '+played.losses:'—'}
        <small>{played.n===0?'未出场':played.n<10||seeds<10?'样本少':fmtRate(played.wins,played.n)+' 胜率'}</small></span>
      <ChevronDown size={15}/>
    </summary>
    <div className="ur-info">
      <p><b>{u.effectName}</b>　{u.effectText}</p>
      <p>投入 {u.copies} 张，消耗 {u.cost} 能量。起手拿到 {u.opening} 次（{fmtRate(u.opening,total)}）。累计上手 {u.plays+u.left+u.discarded} 张，打出 {u.plays} 张，手牌弃置 {u.discarded} 张，结束时仍在手中 {u.left} 张。</p>
      <div className="ur-outcomes">
        {split.map(([name,s])=><div key={name}><b>{name} · {s.n} 次</b>
          <small>{s.n?summary(s):'暂无记录'}</small>
          <small>{s.n===0?'—':s.n<10?'少于 10 次，暂不列胜率':seeds<10?'种子少于 10 个，暂不列胜率':'胜率 '+fmtRate(s.wins,s.n)}</small>
        </div>)}
      </div>
      {held.n>0&&<p>持有未用的 {held.n} 次中，{u.affordableHeld} 次曾在己方行动时有足够能量，{held.n-u.affordableHeld} 次始终没有出牌机会。</p>}
      {best&&<button className="ur-link" onClick={()=>watch(best.game,best.at+1)}>
        <Play size={14}/><span>关键出场 · {sideLabel(best.side)}第 {best.round} 轮 · {playedLane}
          <small>本轮即时分差增幅最大的一步（+{best.swing}）。跳到这步决策，后续行动可能改变结算。</small>
        </span>
      </button>}
      {unused&&<button className="ur-link" onClick={()=>watch(unused.game,unused.at)}>
        <Play size={14}/><span>{unused.affordable?'可打未用':unused.discarded?'上手后弃置':'没有可打机会'} · {sideLabel(unused.side)}第 {unused.round} 轮
          <small>{unused.affordable?'回看最近一局中最后一次能量足够的选择。':unused.discarded?'此局未获得可打机会，跳到从手牌弃置的那一步。':'查看持牌时的能量和行动机会。'}</small>
        </span>
      </button>}
    </div>
  </details>
}
