import {useState,useMemo,useEffect,useRef} from 'react'
import {Layers,ChevronDown,Search,SlidersHorizontal,Check,Grid2X2,List,ArrowDownWideNarrow,SearchX,Sparkles,Download,ChartNoAxesCombined,Redo2,Undo2,Heart,ChevronUp,Library,ChevronsUp,FlagTriangleRight,UserRound,Lightbulb,Ellipsis,PenLine,Shuffle,ArrowRight,BookOpen,Plus,X,Swords,SquareStack,Zap,SlidersVertical,RotateCcw,ChevronRight} from 'lucide-react'
import {COLORS,KINDS,TRIGGER_NAMES,LIMITED,tally,HUES,displayId,clean,dominant,type Card,type Deck,type Stats} from './cards.ts'
import {db,useApp,sorting,extraCount,fresh} from './state.tsx'
import {Picture,Qty,Tile,Empty,ModalBox,SelectBox,toggle,SearchField,cssVar,ColorDot} from './ui.tsx'
import {exactDraw,printChance} from './exact.ts'
import {Adviser} from './Adviser.tsx'
import horizon from '../public/art/horizon.webp'

function Banner(){
  const {work,open,goModels}=useApp()
  return <section className="hero" style={{backgroundImage:'linear-gradient(90deg,rgba(12,12,27,.82),rgba(20,13,32,.27) 39%,transparent 66%),url('+horizon+')'}}>
    <div className="hero-work">
      <div className="hero-en"><i/>{work.en}</div>
      <h1 title={work.name} className={work.name.length>7?'long':''}>{work.name}</h1>
      <button className="switch-work" onClick={()=>open('choose')}><Layers size={15}/>切换作品<ChevronDown size={14}/></button>
    </div>
    <button className="model-entry" onClick={()=>goModels(work)}><ChartNoAxesCombined size={15}/>模型拆解</button>
  </section>
}
function CardTools(){
  const {work,search,filter:f,refine,results,sort,setSort,open,store,layout,resetFilters}=useApp()
  const count=extraCount(f)
  const ap=f.kind==='AP'
  const all=!f.colors.length
  return <div className="card-tools">
    <div className="toolbar">
      <label className="search library-search"><Search size={19}/><input aria-label="搜索卡名、卡号或特征" placeholder="搜索卡名、卡号或特征" value={f.text} ref={search} onChange={e=>refine({...f,text:e.target.value})}/>
      {f.text?<button className="icon" aria-label="清除搜索" onClick={()=>{refine({...f,text:''});search.current?.focus()}}><X size={17}/></button>:<kbd>/</kbd>}</label>
      <div className="color-tabs" role="group" aria-label="卡牌颜色">
        <button title="全部颜色" aria-label="全部颜色" onClick={()=>refine({...f,colors:[]})} aria-pressed={all} className="color-choice rainbow"><i className="multi"/></button>
        {COLORS.map(color=><button key={color} title={color+'色'} className="color-choice" style={cssVar('ink',HUES[color])} aria-pressed={f.colors.includes(color)} aria-label={color+'色'} onClick={()=>refine({...f,kind:ap?'':f.kind,colors:toggle(f.colors,color)})}><i>{f.colors.includes(color)&&<Check size={14} strokeWidth={3}/>}</i></button>)}
      </div>
      <button className={'btn subtle filter-btn '+(count?'is-filtered':'')} onClick={()=>open('filters')}><SlidersHorizontal size={17}/><span>筛选</span>{count>0&&<b>{count}</b>}</button>
      <div className="segmented grid-toggle"><button aria-label="网格视图" aria-pressed={store.layout==='grid'} className={store.layout==='grid'?'active':''} onClick={()=>layout('grid')}><Grid2X2 size={18}/></button><button aria-label="列表视图" aria-pressed={store.layout==='list'} className={store.layout==='list'?'active':''} onClick={()=>layout('list')}><List size={20}/></button></div>
    </div>
    <div className="type-strip">
      <div className="types" role="group" aria-label="卡牌类型">
        {(['',...KINDS] as const).map(k=><button key={k} className={f.kind===k?'active':''} aria-pressed={f.kind===k} onClick={()=>refine({...f,kind:k})}>{k==='AP'?'AP 卡':k||'全部'}{f.kind===k&&<small>{results.length}</small>}</button>)}
      </div>
      {(count>0||!all)&&<button className="reset-tools link" onClick={resetFilters} title="重置筛选"><RotateCcw size={14}/><span>重置</span></button>}
      <SelectBox icon={<ArrowDownWideNarrow size={16}/>} label="排序" className="sort-options" value={String(sort)} change={v=>setSort(Number(v))} options={sorting.map((name,i)=>[String(i),name])}/>
    </div>
  </div>
}
function CardGrid({entries,library=false}:{entries:Card[];library?:boolean}){
  const {more,setMore,store,resetFilters,open}=useApp()
  const [n,show]=useState(40)
  const limit=library?n:more
  const add=()=>library?show(n+40):setMore(more+35)
  const next=useRef<HTMLButtonElement>(null)
  const list=!library&&store.layout==='list'
  useEffect(()=>{
    const btn=next.current
    if(!btn||!('IntersectionObserver' in window))return
    const observer=new IntersectionObserver(rows=>{if(rows.some(e=>e.isIntersecting))add()},{rootMargin:'220px'})
    observer.observe(btn)
    return ()=>observer.disconnect()
  },[limit,entries])
  return entries.length?<><section className={'card-grid '+(list?'is-list':'')} aria-label="卡牌列表">{entries.slice(0,limit).map((c,i)=><Tile key={c.id} c={c} library={library} list={list} eager={i<6}/>)}</section>
    {entries.length>limit?<button ref={next} className="btn subtle see-more" onClick={add}>加载更多 <ChevronDown size={15}/></button>:<div className="grid-end">共 {entries.length} 种卡牌 <button className="link" onClick={()=>window.scrollTo({top:0,behavior:'smooth'})}><ChevronsUp size={15}/>返回顶部</button></div>}</>:
    <Empty headline="没有找到匹配的卡牌" icon={<SearchX/>}><p>试试其他卡名或清除筛选条件。</p>{!library&&<div className="row"><button className="btn subtle" onClick={resetFilters}>重置筛选</button><button className="btn primary" onClick={()=>open('choose')}>切换作品</button></div>}</Empty>
}
export function Favorites(){
  const {store,navigate}=useApp()
  const [term,set]=useState('')
  const all=store.favorites.map(k=>db.byId.get(k)!).filter(Boolean)
  return <><div className="page-title"><h1><Heart size={23}/>我的收藏 <small>{all.length}</small></h1>{!!all.length&&<SearchField value={term} onInput={set} placeholder="搜索收藏"/>}</div>
    {all.length?<CardGrid library entries={all.filter(c=>c.match.includes(clean(term)))}/>:<Empty headline="还没有收藏卡牌" icon={<Heart/>}><p>在卡牌详情点亮爱心，就可以在这里找到它。</p><button className="btn primary" onClick={()=>navigate('builder')}>去组牌工坊</button></Empty>}</>
}
function EnergyChart({stats:s}:{stats:Stats}){
  const max=Math.max(...s.powers,1)
  return <div className="curve" aria-label="费用分布">{s.powers.map((v,i)=><div key={i}><div><b>{v}</b><i style={{height:Math.max(2,62*v/max),opacity:v?1:.25}}/></div><small>{i===7?'7+':i}</small></div>)}</div>
}
function Breakdown(){
  const {stats:s,deck,open,launch}=useApp()
  const [goal,setGoal]=useState('start'),[threshold,setThreshold]=useState(1)
  const options:[string,string][]=[['start','零费产能牌'],['trig','含触发的牌'],['raid','突袭牌'],['cost','0–2 费牌'],...s.entries.flatMap(({card:c}):[string,string][]=>c.kind==='AP'?[]:[[c.id,c.name+' · '+displayId(c)]])]
  const main=dominant(s)
  const select=options.some(([k])=>goal===k)?goal:'start'
  const targets=s.entries.map(x=>x.card).filter(c=>c.kind!=='AP'&&(select==='start'?c.cost===0&&c.ap===1&&c.gen>0&&c.kind!=='事件':select==='trig'?!!c.trigger:select==='raid'?c.keywords.includes('突袭'):select==='cost'?c.cost<=2:c.id===select))
  const hits=targets.reduce((n,c)=>n+deck.cards[c.id],0)
  const single=exactDraw(s.total,hits,0,7,threshold)
  const second=exactDraw(s.total,hits,0,7,threshold,0,true)
  const notes=[
    s.total<50?'还差 '+(50-s.total)+' 张主卡。':'主卡组通过 50 张构筑检查。',
    ...(s.total>=20&&s.producers/s.total<.2?['零费产能牌占比偏低，试着加入能在前期提供能量的角色。']:[]),
    ...(main&&s.colors[main]+s.colors.全<s.total?['多色构筑请留意各色能量需求。']:[]),
    ...(s.ap<3?['另备 '+(3-s.ap)+' 张通用行动点卡。']:[]),
  ]
  return <div className="breakdown">
    <div className="stat-heading"><b>费用曲线</b><small>平均费用 <strong>{s.total?(s.energy/s.total).toFixed(2):'—'}</strong></small></div>
    <EnergyChart stats={s}/>
    <div className="stat-heading"><b>起手概率</b><small>{s.total} 张中命中 {hits} 张</small></div>
    <div className="row draw-settings">
    <SelectBox value={select} options={options} change={setGoal} label="命中条件"/><SelectBox value={''+threshold} options={[1,2,3,4].map(t=>[String(t),'至少 '+t+' 张'])} change={v=>setThreshold(+v)} label="起手张数"/></div>
    <div className="odds"><div><b>{printChance(single)}</b>起手 7 张</div><div><b>{printChance(second)}</b>未命中后换牌一次</div></div>
    <p className="hint">按当前主卡数计算，换牌时先放置原手牌。{s.total<14?'牌数不足时不计算。':''}</p>
    {single&&<p className="hint">起手 {single.fraction}{second?'，可换一次 '+second.fraction:''}</p>}
    {s.total>0&&<Adviser deck={deck} base={deck} groups={{a:targets.map(c=>c.id),b:[],draw:7,minA:threshold,minB:1,retry:false}}/>}
    <div className="stat-heading"><b>触发分布</b><small>共 {s.triggered} 张</small></div>
    <div className="caps">{LIMITED.map(t=><div key={t}><small>{t}</small><b>{s.triggers[t]} <em>/ 4</em></b></div>)}</div>
    <div className="stat-heading"><b>构筑提醒</b><Lightbulb size={16}/></div>
    {notes.map(t=><p key={t} className="hint">{t}</p>)}
    {s.total===50&&<button className="btn subtle" onClick={()=>launch(deck)}><Swords size={16}/>人机练习</button>}
  </div>
}
const typeStats=[['角色',UserRound,'#b295ff'],['场地',FlagTriangleRight,'#54cfbd'],['事件',Zap,'#ecb366']] as const
export function DeckPanel({mobile=false}:{mobile?:boolean}){
  const {stats,work,deck,open,detail,tab,setTab,mode,setMode,canUndo,canRedo,undo,goLab,launch}=useApp()
  const {total}=stats
  const rows=stats.entries.filter(({card})=>(card.kind==='AP')===(mode==='AP'))
  const list=useRef<HTMLDivElement>(null)
  const prev=useRef(stats.entries.length)
  useEffect(()=>{
    if(list.current&&stats.entries.length>prev.current)list.current.scrollTop=list.current.scrollHeight
    prev.current=stats.entries.length
  },[stats.entries.length])
  return <aside className={'deck-panel '+(mobile?'mobile-panel':'')} aria-label="当前卡组">
    <div className="deck-top">
      <div className="deck-title">
        <button className="deck-name" onClick={()=>open('rename')} title="修改卡组名称"><h2>{deck.name}</h2>{deck.sample&&<small className="draft-example">示例</small>}<PenLine size={15}/></button>
        <button className="icon plain more-deck" onClick={()=>open('menu')} aria-label="卡组操作" title="卡组操作"><Ellipsis size={21}/></button>
      </div>
      <div className="deck-progress">
        <span><SquareStack size={16}/>主卡组</span>
        <b className={total===50?'complete':''}>{total}<small> / 50</small></b>
        <button aria-pressed={mode==='AP'} className={'ap-counter '+(mode==='AP'?'active':'')} title="查看行动点卡" onClick={()=>{setTab('cards');setMode(mode==='AP'?'all':'AP')}}>AP <b>{stats.ap} / 3</b><ChevronRight size={12}/></button>
      </div>
      <div className="track"><i style={{width:total*2+'%'}}/></div>
      <div className="type-stats">
        {typeStats.map(([t,Icon,color])=><span key={t}><Icon size={16} color={color}/>{t}<b>{stats.kinds[t]}</b></span>)}
      </div>
    </div>
    <div className="deck-tabs">
      <button className={tab==='cards'?'active':''} onClick={()=>{setTab('cards');setMode('all')}}>卡组列表</button>
      <button className={tab==='stats'?'active':''} onClick={()=>setTab('stats')}>构筑分析</button>
      <div className="row"><button className="icon plain" aria-label="撤销" title="撤销" disabled={!canUndo} onClick={()=>undo()}><Undo2 size={16}/></button><button className="icon plain" aria-label="重做" title="重做" disabled={!canRedo} onClick={()=>undo(true)}><Redo2 size={16}/></button></div>
    </div>
    <div className="deck-scroll" ref={list} key={tab+mode}>
      {tab==='stats'?<Breakdown/>:<>
      {mode==='AP'&&<div className="ap-title">行动点卡 <span>{stats.ap} / 3</span><button className="link" onClick={()=>setMode('all')}>返回主卡组</button></div>}
      {rows.length?rows.map(({card:c})=><div className="deck-row" key={c.id} style={cssVar('ink',HUES[c.color])}>
        <button className="deck-card" onClick={()=>detail(c)} title={c.name+' '+displayId(c)}><span className="deck-crop"><Picture c={c} small/></span><span className="deck-copy"><b>{c.name}</b><code>{displayId(c)}</code></span></button>
        <Qty c={c}/></div>):mode==='AP'?<Empty headline="还没有指定行动点卡" icon={<Zap/>}><p>可使用任意作品的 3 张行动点卡。未选择的部分可另备通用 AP。</p></Empty>:
      <Empty headline="从第一张卡开始" icon={<Layers/>}><p>点击卡牌旁的加号，或从推荐体系开始组牌。</p><button className="btn subtle" onClick={()=>goLab(work)}><Sparkles size={16}/>智能组牌</button></Empty>}
      </>}
    </div>
    <div className="deck-bottom">
      {total===50?<button className="btn primary" onClick={()=>launch(deck)}><Swords size={17}/>人机练习</button>:<button className="btn primary" onClick={()=>open('auto')}><Sparkles size={17}/>智能补全</button>}
      <button className="btn subtle" onClick={()=>open('draw')}><Shuffle size={16}/>试抽</button>
      <button className="btn subtle" onClick={()=>open('export')}><Download size={16}/>导出</button>
    </div>
  </aside>
}
export function Builder(){
  const {results,stats,deck,open,launch}=useApp()
  return <main className="frame workspace">
    <div className="pool"><Banner/><CardTools/><CardGrid entries={results}/></div>
    <DeckPanel/>
    <div className="deck-dock"><button onClick={()=>open('deck')}><Layers size={21}/><span>{deck.name}</span><b>{stats.total}/50</b><ChevronUp size={15}/></button>
      <button className="btn primary" onClick={()=>stats.total===50?launch(deck):open('auto')}>{stats.total===50?<><Swords size={16}/>练习</>:<><Sparkles size={16}/>补全</>}</button></div>
  </main>
}
