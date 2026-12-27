import {compileFx} from './compileFx.ts'
import {effectName,effectText} from './battleFx.ts'
import {qualifies} from './constraints.ts'
import {useMemo,useState} from 'react'
import {ArrowRight,BookOpen,ChevronRight,ChartNoAxesCombined,ScanSearch,Download,FileJson,Workflow,TriangleAlert,BookMarked,GitBranch,ExternalLink} from 'lucide-react'
import {db,useApp} from './state.tsx'
import {Picture,ModalBox,SelectBox,SearchField,Empty,ColorDot} from './ui.tsx'
import {displayId,clean,artOf,siteLink,limitOf,TRIGGER_NAMES,type Card,type Work} from './cards.ts'
import {probability,pct} from './analysis.ts'
import {cardModel,relations,snapshot,compareCard} from './model.ts'
import {download} from './io.ts'
import './effects.css'

function Fact({label,values}:{label:string;values:string[]}){
  return values.length?<div><dt>{label}</dt><dd>{values.join(' · ')}</dd></div>:null
}
function saveJSON(c:Card,w:Work){download(displayId(c)+'-结构化解读.json',JSON.stringify(snapshot(w,c),null,2),'application/json')}
export function EffectPanel({card:c}:{card:Card}){
  const w=db.titles.get(c.series)!
  const {detail,deck,stats,goModels}=useApp()
  if(c.kind==='AP')return null
  const m=cardModel(c)
  const actions=compileFx(c,w.cards.filter(x=>x.kind!=='AP'&&deck.cards[x.id]>0))
  const profile={skill:m.practice.skill,fx:actions.length?actions:undefined}
  const {median,bpDifference,count}=compareCard(w,c)
  const links=relations(w,c).slice(0,4)
  const n=deck.cards[c.id]||0
  const text=m.text||(c.reviewed?'本卡没有额外正文效果。':m.cues.length?'官网检索线索 · '+m.cues.join('、'):c.keywords.length?'已收录 '+c.keywords.join('、')+'。完整条件以卡面为准。':'未附效果文本。可以在导入的全卡表中补充效果列。')
  return <section className="eff">
    <div className="eff-head"><h3><BookOpen size={17}/>卡效解读</h3><small>{m.source}</small>
      <button className="link" onClick={()=>saveJSON(c,w)} title="下载此卡的结构化解读"><FileJson size={15}/>导出</button></div>
    {!m.text&&<p className="eff-copy">{text}</p>}
    <div className="eff-roles">{m.roles.map(tag=><span key={tag}>{tag}</span>)}</div>
    <dl>
      <Fact label="时机" values={m.when}/>
      <Fact label="前提线索" values={m.conditions}/>
      <Fact label="资源变动" values={m.costs}/>
      <Fact label="数值要求" values={m.rules.map(r=>r.show)}/>
      <Fact label="涉及对象" values={m.targets}/>
      <Fact label="时限与次数" values={m.limits}/>
      <Fact label="点名卡牌" values={m.names}/>
      <Fact label="特征要求" values={m.traits}/>
    </dl>
    {m.rules.filter(t=>t.candidate).map((r,i)=>{
      const eligible=w.cards.filter(t=>qualifies(t,r)&&limitOf(t,deck.format)>0)
      const matches=eligible.reduce((n,t)=>n+(deck.cards[t.id]||0),0)
      return <details key={i} className="eff-more eff-eligible">
        <summary><ScanSearch size={15}/><span>{r.show} · {eligible.length} 种候选{deck.series===w.id?' · 已带 '+matches+' 张':''}</span><ChevronRight size={15}/></summary>
        <p className="hint">{r.fragment}。仅按角色数值与已识别的颜色核对，其他要求请看原文。</p>
        <div>{eligible.slice(0,32).map(t=><button key={t.id} disabled={t.id===c.id} onClick={()=>detail(t)}>{t.name} · {displayId(t)}{deck.cards[t.id]?' ×'+deck.cards[t.id]:''}</button>)}{eligible.length>32&&<small>仅展示前 32 种</small>}</div>
      </details>
    })}
    {m.clauses.length>0&&<details className="eff-more">
      <summary><GitBranch size={15}/>逐句拆解 <strong>{m.clauses.length}</strong><ChevronRight size={15}/></summary>
      {m.clauses.map((cl,i)=><div key={i} className="eff-step">
        <p>{i+1}. {cl.text}</p>
        <dl><Fact label="时机" values={cl.when}/><Fact label="条件" values={cl.requires}/><Fact label="资源变化" values={cl.price}/><Fact label="对象" values={cl.targets}/><Fact label="结果标签" values={cl.outcomes.length?cl.outcomes:['未匹配，按原句核对']}/><Fact label="数值" values={cl.values}/><Fact label="时限" values={cl.limits}/></dl>
      </div>)}
    </details>}
    {m.supply?.note&&<p className="hint energy-source">{m.supply.note}</p>}
    {m.cautions.length>0&&<p className="eff-warn"><TriangleAlert size={14}/><span>{m.cautions.join(' ')}</span></p>}
    <div className="eff-numbers">
      <div><small>投入</small><b>{c.cost} 费 · {c.ap} AP</b></div>
      <div><small>产能</small><b>{c.gen} 点</b></div>
      <div><small>同档 BP 中位数</small><b>{bpDifference!==null&&count>1?median:'—'}</b></div>
      <div><small>起手见到此卡</small><b>{n?pct(probability(stats.total,n)):'—'}</b></div>
    </div>
    <p className="hint">{bpDifference!==null&&count>1?'与本作品 '+count+' 种同类型、同费用、同 AP 牌相比，基础 BP '+(bpDifference>0?'高 '+bpDifference:bpDifference<0?'低 '+(-bpDifference):'持平')+'。':'同档 BP 样本不足。'}{n?'当前卡组 '+stats.total+' 张中投入 '+n+' 张，按起手 7 张计算。':'此卡还未加入当前卡组。'}</p>
    {!!links.length&&<><div className="eff-head"><h4>搭配候选</h4><span>按文本与特征推断</span></div>
      <div className="eff-links">{links.map(({target:t,reason})=><button key={t.id} onClick={()=>detail(t)}><Picture c={t} small/><span><b>{t.name} · {t.cost} 费</b><small>{reason}</small></span><ChevronRight size={14}/></button>)}</div>
    </>}
    <p className="eff-mapping"><b>三路练习 · {actions.length?'':'基础技能 · '}{effectName(profile)}</b> {effectText(profile)}{actions.some(x=>x.op==='link'||x.op==='search')&&' 目标按当前牌组统计。'}</p>
    <button className="link" onClick={()=>goModels(w)}><ChartNoAxesCombined size={16}/>查看{w.name}的模型拆解 <ArrowRight size={15}/></button>
  </section>
}
function summarize(w:Work){
  const models=w.cards.map(c=>({c,m:cardModel(c)}))
  const counts=new Map<string,number>()
  for(const {m} of models)for(const role of m.roles)counts.set(role,(counts.get(role)||0)+1)
  return {models,roles:Array.from(counts.entries()).sort((a,b)=>b[1]-a[1])}
}
function csvCell(v:unknown){
  const s=String(v??'')
  return '"'+(/^[\s]*[=+\-@]/.test(s)?"'":'')+s.replaceAll('"','""')+'"'
}
function writeModels(w:Work,items:Card[],json:boolean){
  const rows=items.map(c=>snapshot(w,c))
  if(json){download(w.name+'-卡效模型.json',JSON.stringify({version:1,series:w.name,cards:rows},null,2),'application/json');return}
  const matrix=[['作品','卡号','卡名','类型','颜色','费用','消耗AP','BP','产能','产能依据','特征','效果','触发','触发说明','持有数量','同号上限','关键词','体系','来源','官网检索线索','功能','时机','条件线索','资源变化','对象','数值要求','时限','点名','特征要求','比较组种数','同档BP中位数','同档BP差值','候选配合','待复核','基础技能','基础练习效果','卡效实战片段（全作品）'],
    ...rows.map(x=>[w.name,x.id,x.name,x.type,x.color,x.energy,x.ap,x.bp,x.output,x.supply?.note,x.attributes,x.text,x.trigger.type,x.trigger.description,x.stock,x.maxCopies,x.keywords,x.group,x.source,x.cues,x.roles,x.when,x.conditions,x.costs,x.targets,x.rules.map(t=>t.show),x.limits,x.names,x.traits,x.comparison.count,x.comparison.median||'',x.comparison.bpDifference,x.related.map(r=>r.id+' '+r.reason),x.cautions,x.practice.skill,x.practice.rule,x.battle])]
  download(w.name+'-卡效模型.csv','\ufeff'+matrix.map(row=>row.map(v=>csvCell(Array.isArray(v)?v.join(' / '):v)).join(',')).join('\r\n'),'text/csv;charset=utf-8')
}
export function Models(){
  const {modelWork,work,detail,deck,goLab,importOpen}=useApp()
  const w=modelWork||work
  const {models,roles}=useMemo(()=>summarize(w),[w])
  const [role,setRole]=useState(''),[query,search]=useState(''),[scope,setScope]=useState('all'),[take,setTake]=useState(30)
  const withText=models.filter(({m})=>m.text).length
  const own=w.id===deck.series
  const show=models.filter(({c,m})=>(!role||m.roles.includes(role))&&(!query||c.match.includes(clean(query))||clean([...m.roles,...m.when,...m.names].join(' ')).includes(clean(query)))&&
   (scope==='all'||(scope==='own'&&!!deck.cards[c.id])||(scope==='text'&&m.text)||(scope==='cues'&&m.cues.length>0)||(scope==='partial'&&m.source==='仅参数')||(scope==='check'&&m.cautions.length)))
  const options:[string,string][]=[['all','全部主卡'],['text','有正文'],['cues','索引线索'],['partial','仅参数'],['check','需复核']]
  if(own)options.push(['own','当前卡组'])
  return <ModalBox wide className="model-dialog" title="模型拆解" footer={<>
    <button className="link" disabled={!show.length} onClick={()=>writeModels(w,show.map(x=>x.c),true)}><FileJson size={15}/>JSON</button>
    <button className="btn subtle" disabled={!show.length} onClick={()=>writeModels(w,show.map(x=>x.c),false)}><Download size={16}/>导出明细</button>
    <button className="btn primary" onClick={()=>goLab(w)}>智能组牌<ArrowRight size={16}/></button></>}>
    <div className="md-head"><h2>{w.name}</h2><button className="link" onClick={()=>importOpen()}>导入卡表</button></div>
    <p className="hint">共 {models.length} 种主卡，其中 {withText} 种有正文，{models.filter(x=>x.m.source==='无正文').length} 种已核对无正文。其余按参数和关键词分析。</p>
    <details className="eff-more md-guide"><summary><Workflow size={16}/>查看组牌和决策模型<ChevronRight size={15}/></summary>
      <ol><li><b>拆效果</b>　逐句提取时机、条件、资源、目标与结果。触发栏独立保留，缺失的正文不补写。</li>
      <li><b>找体系</b>　按作品和颜色分组。优先采用指定体系，再比较特征、点名与同名配合、效果相似度。共享特征不保证满足发动条件。</li>
      <li><b>选 50 张</b>　以持有量、同号上限与触发合计为约束，逐张评估费用缺口、零费产能、角色占比、效果联动等。对每个方向比较 8 次候选构筑。</li>
      <li><b>看模拟</b>　对局用原创三路规则，将每张卡映射为一种技能。AI 根据场上分差、焦点路、能量和己方可见手牌比较行动，再估计下一手。相同局面优先沿用纠正，相似局面只调整偏好。</li></ol>
      <p className="hint">文本分析与策略均在本机按规则计算，复杂条件需要核对原文。对局结果不能预测官方环境胜率。</p>
    </details>
    <h4 className="md-title">功能分布 <small>一张卡可计入多项，点击筛选</small></h4>
    <div className="md-roles">{roles.map(([name,n])=><button key={name} className={name===role?'on':''} onClick={()=>{setRole(role===name?'':name);setTake(30)}} aria-pressed={name===role}>{name}<strong>{n}</strong></button>)}</div>
    <div className="md-search"><SearchField placeholder="搜索卡名、条件、功能或效果" value={query} onInput={search}/><SelectBox value={scope} options={options} change={setScope} label="卡效范围"/></div>
    <div className="md-counter">匹配 {show.length} 种卡牌 {role||scope!=='all'||query?<button className="link" onClick={()=>{search('');setRole('');setScope('all')}}>重置筛选</button>:null}</div>
    <div className="md-cards">
      {show.slice(0,take).map(({c,m})=><button key={c.id} onClick={()=>detail(c)} aria-label={'解读 '+c.name+' '+displayId(c)}>
        <span className="md-name"><span><ColorDot color={c.color}/><b>{c.name}</b></span><small>{displayId(c)} · {c.cost} 费</small></span>
        <span className="md-summary"><b>{m.roles.join(' / ')}</b><small>{m.text||m.cues.join('、')||m.keywords.join('、')||(c.reviewed?'已核对无正文':'未收录效果正文')}</small></span>
        <small>{m.source}</small><ChevronRight size={15}/>
      </button>)}
    </div>
    {show.length>take&&<button className="btn subtle see-more" onClick={()=>setTake(take+40)}>显示更多</button>}
    {!show.length&&<Empty headline="此范围没有匹配的卡牌" icon={<ScanSearch size={22}/>}/>}
  </ModalBox>
}
