import {useMemo,useState} from 'react'
import {ArrowUpRight,ChartNoAxesCombined,ChevronDown,FileDown,Lightbulb,Play} from 'lucide-react'
import {db,useApp} from './state.tsx'
import {SITES,type RecordGame} from './battle.ts'
import {download} from './io.ts'
import {analyzeGames,byUsage,caveat,fmtRate,mean,recoverDeck,serializable,suggestions,type SnapshotStats} from './arenaReport.ts'
import {effectName} from './battleFx.ts'
import './arenaReport.css'

type Props={items:RecordGame[];watch:(game:RecordGame,pos?:number)=>void}
type Count=SnapshotStats['overall']
const rate=(r:Count)=>fmtRate(r.wins,r.n)
const split=(r:Count)=>r.n?r.wins+' 胜 / '+r.n+' 次':'暂无样本'
const total=(r:Count)=>r.wins+' 胜 · '+r.draws+' 平 · '+(r.n-r.wins-r.draws)+' 负'
export function ArenaReport({items,watch}:Props){
  const [expanded,expand]=useState(false)
  return <section className="prism-analysis">
    <button className="pa-title" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
      <ChartNoAxesCombined size={18}/><b>对局分析</b><small>{items.length} 局 · 构筑、战线与技能</small><ChevronDown size={17}/>
    </button>
    {expanded&&<Comparisons {...{items,watch}}/>}
  </section>
}
function Comparisons({items,watch}:Props){
  const [active,choose]=useState<SnapshotStats['force']|null>(null)
  const {rows,skipped}=useMemo(()=>analyzeGames(items),[items])
  const current=rows.find(r=>r.force===active)??rows[0]
  function save(){
    const data={version:1,rules:'棱镜战线',sourceGameIds:items.map(g=>g.id),skipped,decks:rows.map(serializable)}
    download('棱镜战线-对局分析.json',JSON.stringify(data,null,2),'application/json;charset=utf-8')
  }
  return <div className="pa-body">
    {!!skipped&&<p>有 {skipped} 局无法按原始记录还原，已从分析中排除。</p>}
    {current&&<>
      <div className="prism-section">
        <p>共 {rows.length} 套构筑，按作品、卡号、张数和战术映射区分。选择一行查看详情。</p>
        <button className="prism-text" onClick={save}><FileDown size={15}/>导出分析</button>
      </div>
      <div className="pa-roster">
        {rows.map((r,i)=><button key={i} aria-pressed={current===r} className="pa-report-row" onClick={()=>choose(r.force)}>
          <span><b>{String(i+1).padStart(2,'0')}　{r.force.label}</b><small>{r.force.series} · {r.overall.n} 次出场</small></span>
          <span><small>总胜率</small><b>{rate(r.overall)}</b><small>{total(r.overall)}</small></span>
          <span><small>先手胜率</small><b>{rate(r.leading)}</b><small>{split(r.leading)}</small></span>
          <span><small>后手胜率</small><b>{rate(r.following)}</b><small>{split(r.following)}</small></span>
        </button>)}
      </div>
      <OneReport key={rows.indexOf(current)} r={current} watch={watch}/>
    </>}
  </div>
}

function OneReport({r,watch}:{r:SnapshotStats;watch:Props['watch']}){
  const {load,alert}=useApp()
  const recovery=recoverDeck(db,r.force)
  const {overall:t,basedOn:actions,sample}=r
  const names=[...r.names]
  function recover(){
    const fresh=recoverDeck(db,r.force)
    if(!fresh.deck)return alert(fresh.status)
    load(fresh.deck,'已按战绩快照载入「'+fresh.deck.name+'」')
  }
  const bits=[['手动',actions.human],['采纳建议',actions.hint],['AI 决策',actions.ai],['人工纠正',actions.coach]] as const
  const skills=byUsage(r)
  return <div className="pa-detail">
    <div className="prism-section">
      <h3>{r.force.label}</h3>
      <button className="btn subtle" onClick={recover} disabled={!recovery.deck}>载入工坊<ArrowUpRight size={15}/></button>
    </div>
    <small className={!recovery.deck?'pa-missing':''}>{recovery.status}{names.length>1&&' 同构筑名称还包括 '+names.slice(1).join('、')+'。'}</small>
    <div className="pa-grid">
      <div>
        <h4>每轮场均得分 <small>己方 / 对手</small></h4>
        <div className="pa-chart">
          {r.rounds.map((v,i)=><div key={i}>
            <span><i style={{height:(100*v.scored/(t.n*4))+'%'}}/><i style={{height:(100*v.against/(t.n*4))+'%'}}/></span>
            <b>第 {i+1} 轮</b>
            <small><b>{mean(v.scored,t.n)}</b><b>{mean(v.against,t.n)}</b></small>
          </div>)}
        </div>
      </div>
      <div>
        <h4>战线得分 <small>含目标路双倍分</small></h4>
        <div className="pa-lanes"><small>战线</small><small>场均得分</small><small>场均失分</small><small>出牌次数</small>
          {r.lanes.map((v,i)=><div key={i}><b>{SITES[i]}</b><b>{mean(v.scored,t.n)}</b><b>{mean(v.against,t.n)}</b><b>{v.targets}</b></div>)}
        </div>
        <p>2 分路共拿下 {r.bonus.wins} / {r.bonus.n} 次，得 {r.bonus.scored} 分，失 {r.bonus.against} 分。</p>
      </div>
      <div>
        <h4>实际行动 <small>{r.played+r.passed} 次决策</small></h4>
        <div className="pa-decisions">{bits.map(([label,n])=><div key={label}><span>{label}</span><b>{n} 次</b><small>{fmtRate(n,r.played+r.passed)}</small></div>)}</div>
        <p>出牌 {r.played} 次，平均消耗 {mean(r.spent,r.played)} 能量。停手 {r.passed} 次，其中 {r.stalled} 次没有可支付的手牌。</p>
      </div>
      <div>
        <h4>技能使用 <small>按实际出牌次数统计</small></h4>
        {skills.length?<div className="pa-skills">
          {skills.map(([k,n])=><div key={k}>
            <span>{k}</span><span><i style={{width:fmtRate(n,r.played)}}/></span>
            <b>{n} 次</b><small>{fmtRate(n,r.played)}</small>
          </div>)}
        </div>:<p>没有出牌记录。</p>}
        <p>按单位所带技能计数，条件技能可能没有发动。</p>
      </div>
    </div>
    {!!r.effects.size&&<section className="pa-effects">
      <h4>卡效实测</h4>
      <p>按结算步骤计数。检索看实际入手，衔接看是否获得加成，削弱看实际扣除。点次数可回放一例。</p>
      <div><b>动作</b><b>判定</b><b>生效</b><b>落空</b><b>生效率</b></div>
      {[...r.effects].map(([name,x])=><div key={name}>
        <strong>{name}</strong><span>{x.resolved}</span>
        {([x.hit,x.miss] as const).map((example,i)=>example?
          <button key={i} className="prism-text" aria-label={'回看'+name+(i?'落空':'生效')} onClick={()=>watch(example.game,example.pos)}><Play size={12}/>{i?x.resolved-x.changed:x.changed}</button>:<span key={i}>0</span>)}
        <span>{fmtRate(x.changed,x.resolved)}</span>
      </div>)}
      {!!r.targets.size&&<details className="pa-targets">
        <summary>逐卡检查检索和衔接 · {r.targets.size} 项</summary>
        <p>目标数按原配扣除当前发动卡。实际可用数量还会随抽牌、出牌和弃牌改变。</p>
        {[...r.targets].sort(([,a],[,b])=>a.copies-b.copies||b.attempts-a.attempts).map(([id,t])=>
          <article key={id}>
            <div><strong>{t.id} · {t.action}</strong>
              <small>{!t.copies?(t.action==='检索'?'没有匹配目标':'没有匹配底座'):
                (t.action==='检索'?'匹配目标 ':'匹配底座 ')+t.copies+' 张'}　生效 {t.hits} / {t.attempts} 次</small>
            </div>
            {t.sample&&<button className="prism-text" onClick={()=>watch(t.sample!.game,t.sample!.pos)}><Play size={13}/>回看落空</button>}
          </article>)}
      </details>}
    </section>}
    <div className="pa-observation">
      <div className="prism-section"><h4><Lightbulb size={17}/>复盘建议</h4>
        {sample&&<button className="prism-text" onClick={()=>watch(sample.game,sample.position)}><Play size={13}/>看失分示例 · {sample.side?'B':'A'} 方第 {sample.round} 轮</button>}
      </div>
      {suggestions(r).map(v=><p key={v}>{v}</p>)}
      <small>{caveat(r)} 对局结果也会受对手、先后手及指导偏好影响。</small>
    </div>
    <details className="pa-units">
      <summary>逐卡使用记录 · {r.unitUses.size} 种战术单位</summary>
      <div>
        <span>战术单位</span><span>投入</span><span>起手张数</span><span>出牌次数</span>
        {[...r.unitUses.values()].sort((a,b)=>b.plays-a.plays).map(({token:v,openings,plays})=>
          <div key={v.key}><b>{v.name} <small>{effectName(v)}</small></b><span>{v.count}</span><span>{openings}</span><span>{plays}</span></div>)}
      </div>
    </details>
  </div>
}
