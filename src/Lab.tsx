import {useEffect,useMemo,useRef,useState} from 'react'
import {AlertCircle,ArrowRight,ArrowUpRight,Bookmark,BookmarkCheck,Bot,Check,ChevronDown,ChevronRight,ChevronUp,CircleCheck,FileDown,FileSpreadsheet,FolderOpen,Grid2X2,Layers,Link2,RotateCcw,ScanSearch,Settings2,ShieldCheck,Sparkles,Swords,Trash2,Upload,X,Zap} from 'lucide-react'
import templateURL from '../public/data/template.xlsx'
import {cardModel} from './model.ts'
import {db,useApp} from './state.tsx'
import {ColorDot,Empty,ModalBox,Picture,cssVar} from './ui.tsx'
import {HUES,MAIN,capacity,displayId,tally,validate,type Card,type Deck,type Work} from './cards.ts'
import {pct,jointProbability,type Profile} from './analysis.ts'
import {plansFor,type Plan} from './engines.ts'
import {compilePool,detect,fieldName,fields,type Field,type PoolReport,type Remap} from './pools.ts'
import {decodeText,readTable,tableText,type Sheet} from './table.ts'
import {acceptGroups} from './vault.ts'
import {parseList} from './io.ts'
import {sampleRows} from './sample.ts'
import './lab.css'
import {DeckTuner,useTune} from './DeckTuner.tsx'

function TemplateLink(){
  return <a href={templateURL} download="全卡表导入模板.xlsx" className="lab-inline"><FileDown size={16}/>下载 Excel 模板</a>
}
function callout(message:string){
  return <div className="lab-warning" role="alert"><AlertCircle size={16}/><span>{message}</span></div>
}
type Source={name:string;sheets:Sheet[]}
type Pane='pool'|'deck'
function FileChooser({pane,busy,load}:{pane:Pane;busy:boolean;load:(f:File)=>void}){
  const input=useRef<HTMLInputElement>(null)
  const [over,setOver]=useState(false)
  const pool=pane==='pool'
  return <div className="lab-file-entry">
    <input ref={input} hidden type="file" aria-label={pool?'选择全卡表文件':'选择卡组文件'} disabled={busy}
      accept={pool?'.xlsx,.csv,.tsv,.txt,.json':'.txt,.json'}
      onChange={e=>{const f=e.currentTarget.files?.[0];if(f)load(f);e.currentTarget.value=''}}/>
    <button className={'lab-drop'+(over?' over':'')} disabled={busy} onClick={()=>input.current?.click()}
      onDragOver={e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';setOver(true)}}
      onDragLeave={e=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))setOver(false)}}
      onDrop={e=>{e.preventDefault();setOver(false);const f=e.dataTransfer.files?.[0];if(f&&!busy)load(f)}}>
      <span className="lab-drop-icon">{pool?<FileSpreadsheet size={24}/>:<FolderOpen size={24}/>}</span>
      <b>{busy?'正在读取…':over?'松开文件':pool?'选择或拖入全卡表':'选择或拖入卡组文件'}</b>
      <span>{pool?'XLSX、CSV、TSV、JSON、TXT · 最大 16 MB':'TXT、JSON · 最大 100 KB'}</span>
    </button>
  </div>
}
function colName(i:number):string{
  return (i>=26?colName(Math.floor(i/26)-1):'')+String.fromCharCode(65+i%26)
}
function MappingTools({source,maps,change}:{source:Source;maps:Remap[];change:(v:Remap[])=>void}){
  const [which,show]=useState(0)
  const sheet=source.sheets[which],map=maps[which]
  const patch=(next:Remap)=>change(maps.map((m,i)=>i===which?next:m))
  const head=sheet.rows[map.start]??[]
  const cols=Math.min(200,Math.max(head.length,...sheet.rows.slice(map.start,map.start+4).map(r=>r?.length??0).filter(Boolean)))
  function update(k:Field,v:string){
    const columns={...map.columns}
    if(v==='')delete columns[k]
    else {
      for(const f of fields)if(columns[f]===+v)delete columns[f]
      columns[k]=+v
    }
    patch({...map,columns})
  }
  function setRow(row:number){
    const columns=detect({name:sheet.name,rows:[sheet.rows[row]]}).columns
    patch({start:row,columns})
  }
  return <div className="lab-mapping">
    <div className="lab-map-opts">
      {source.sheets.length>1&&<label>当前工作表<select value={which} onChange={e=>show(+e.target.value)}>
        {source.sheets.map((s,i)=><option key={i} value={i}>{s.name}</option>)}
      </select></label>}
      <label>表头行<select value={map.start} onChange={e=>setRow(+e.target.value)}>
        {sheet.rows.slice(0,100).map((row,i)=>row?.length?<option key={i} value={i}>第 {i+1} 行 · {row.filter(Boolean).slice(0,3).join(' / ').slice(0,34)}</option>:null)}
      </select></label>
      <button className="lab-inline" onClick={()=>{const next=detect(sheet);patch(sheet.rows[next.start]?next:{...next,start:map.start})}}><RotateCcw size={14}/>重新识别</button>
    </div>
    <div className="lab-map-grid">
      {fields.map(k=><label key={k}>{fieldName(k)}
        <select value={map.columns[k]??''} onChange={e=>update(k,e.target.value)}>
          <option value="">不使用</option>
          {Array.from({length:cols},(_,i)=><option key={i} value={i}>{colName(i)} · {String(head[i]??'空表头').slice(0,28)}</option>)}
        </select>
      </label>)}
    </div>
    <p>每一列只能对应一个字段。选择已使用的列时，原来的对应关系会自动清除。</p>
  </div>
}
function Preview({report}:{report:PoolReport}){
  const [which,select]=useState('')
  const group=report.groups.find(g=>g.token===which)??report.groups[0]
  if(!group)return null
  const duplicate=db.titles.has(group.token)
  return <div className="lab-preview">
    <div className="lab-templates">
      <strong>数据预览</strong>
      {report.groups.length===1?<span>{group.name}</span>:<select aria-label="预览作品" value={group.token} onChange={e=>select(e.target.value)}>
        {report.groups.map(g=><option key={g.token} value={g.token}>{g.name} · {g.items.length} 种</option>)}
      </select>}
    </div>
    <div className="lab-table">
      <table aria-label="前 4 行卡牌预览">
        <thead><tr>{['卡号','卡名','费用','类型','特征','效果','持有'].map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{group.items.slice(0,4).map(c=><tr key={c.sourceId}>
          <td>{c.sourceId}</td><td><ColorDot color={c.color}/>{c.name}</td><td>{c.cost}</td><td>{c.kind}</td>
          <td>{c.traits.join(' / ')||'—'}</td><td title={c.effect}>{c.effect||c.keywords.join(' / ')||'—'}</td><td>{c.stock??'—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p>{duplicate?'这份卡表已导入，将复用已有版本。':'每次修改卡表后重新导入都会保留旧版本。'}{report.groups.length>1?'本次会导入全部作品，可在智能组牌页切换。':''}</p>
  </div>
}

export function ImportDialog(){
  const {incoming,deck,load,close,goLab,alert,setPoolError}=useApp()
  const [pane,setPane]=useState<Pane>(incoming?'deck':'pool')
  const [raw,setRaw]=useState('')
  const [deckRaw,setDeck]=useState(incoming)
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const [source,setSource]=useState<Source|null>(null)
  const [maps,setMaps]=useState<Remap[]>([])
  const [showMap,toggleMap]=useState(false)
  const [fallback,name]=useState('')
  const panel=useRef<HTMLDivElement>(null)
  useEffect(()=>{panel.current?.closest('.popup-body')?.scrollTo(0,0)},[source,pane])
  const single=pane==='deck'
  const parsed=useMemo(()=>deckRaw.trim()?parseList(db,deckRaw,deck.format):null,[deckRaw,deck.format])
  const stats=parsed?.deck?tally(db,parsed.deck):null
  const checked=useMemo(()=>{
    if(!source)return null
    try{return {data:compilePool(db,source.sheets,maps,fallback),problem:''}}
    catch(e){return {data:null,problem:e instanceof Error?e.message:'请检查文件格式'}}
  },[source,maps,fallback])
  const report=checked?.data
  const valid=!!report?.groups.length&&!report.problems.length
  function inspect(sheets:Sheet[],filename:string){
    if(!sheets.length)throw Error('没有找到带数据的工作表')
    setError('');setMaps(sheets.map(sheet=>{const m=detect(sheet);return sheet.rows[m.start]?m:{...m,start:Math.max(0,sheet.rows.findIndex(r=>r?.length))}}));setSource({name:filename,sheets});toggleMap(false);name('')
  }
  async function readFile(file:File){
    setBusy(true);setError('')
    try{
      if(single){
        setDeck('')
        if(file.size>100000)throw Error('请选择 100 KB 以内的单套卡组文件')
        const content=decodeText(new Uint8Array(await file.arrayBuffer()))
        if(!content.trim())throw Error('文件没有内容')
        setDeck(content)
      }else inspect(await readTable(file),file.name)
    }catch(e){setError(e instanceof Error?e.message:'文件读取失败，请改用粘贴')}
    finally{setBusy(false)}
  }
  async function proceed(){
    if(busy)return
    if(single){
      if(parsed?.deck)load(parsed.deck,'已导入卡组')
      return
    }
    if(!source){
      try{inspect(tableText(raw),'粘贴的表格')}
      catch(e){setError(e instanceof Error?e.message:'请检查表格内容')}
      return
    }
    if(!report||!valid)return
    try{
      setBusy(true);setError('')
      const cached=await acceptGroups(db,report.groups)
      const works=report.groups.map(g=>db.titles.get(g.token)!)
      if(!cached)setPoolError('卡表仅在本次打开期间有效，请保留原文件用于下次导入。')
      goLab(works.find(w=>w.available)??works[0])
      alert('已读取 '+report.groups.length+' 部作品，共 '+report.total+' 种卡牌')
    }catch(e){setError(e instanceof Error?e.message:'导入失败，请下载模板核对字段');setBusy(false)}
  }
  const action=single?'导入卡组':source?'导入并自动组牌':'预览卡表'
  return <ModalBox wide className="lab-import" title="导入卡表" back={()=>{if(!busy)close()}}
    footer={<>
      <button disabled={busy} className="btn subtle" onClick={()=>{if(!single&&source){setSource(null);setError('')}else close()}}>{!single&&source?'重新选择':'取消'}</button>
      <button className="btn primary" onClick={proceed} disabled={busy||(single?!parsed?.deck:source?!valid:!raw.trim())}>
        {!single&&source?<Sparkles size={17}/>:single?<Upload size={17}/>:<ScanSearch size={17}/>}{busy?'处理中…':action}
      </button>
    </>}>
    <div className="lab-form" ref={panel}>
      <div className="lab-switch">
        {(['pool','deck'] as const).map(p=><button key={p} disabled={busy} aria-pressed={pane===p} onClick={()=>{setPane(p);setError('')}}>{p==='pool'?<FileSpreadsheet size={16}/>:<Layers size={16}/>}{p==='pool'?'全卡表':'单套卡组'}</button>)}
      </div>
      {single?<div className="lab-stack">
        <p>使用本工具导出的卡组文件、组牌码或逐行填写的卡号与数量。自定义牌组需先导入对应的全卡表。</p>
        <FileChooser pane={pane} busy={busy} load={readFile}/>
        <label className="lab-paste">或粘贴组牌码、分享链接或牌表
          <textarea spellCheck={false} value={deckRaw} rows={5} maxLength={100001} onChange={e=>{setDeck(e.target.value);setError('')}} placeholder={'4 ARK-1-042\n3 ARK-1-048\n2 ARK-1-059'}/>
        </label>
        {parsed?.deck&&stats&&<div className="lab-good"><CircleCheck size={18}/><span><b>{parsed.deck.name}</b> · {db.titles.get(parsed.deck.series)?.name} · 主卡组 {stats.total} / 50 · AP {stats.ap} / 3</span></div>}
        {!!parsed?.errors.length&&callout(parsed.errors.join('\n'))}
      </div>:!source?<div className="lab-stack">
        <p>一行一张卡，至少填写卡名和费用。加上特征、效果和持有数量，可以识别更多联动并按库存组牌。</p>
        <FileChooser pane={pane} busy={busy} load={readFile}/>
        <div className="lab-templates"><TemplateLink/><button disabled={busy} className="lab-inline" onClick={()=>inspect([{rows:sampleRows(),name:'穹轨计划'}],'示例全卡表 · 穹轨计划')}><Sparkles size={15}/>试用示例全卡表</button></div>
        <label className="lab-paste">或直接粘贴表格，包含表头
          <textarea spellCheck={false} value={raw} rows={3} onChange={e=>{setRaw(e.target.value);setError('')}} placeholder={'作品\t卡名\t费用\t特征\t效果\n穹轨计划\t拾潮人\t0\t潮汐队\t登场时检索同伴'}/>
        </label>
        <p className="lab-privacy"><ShieldCheck size={15}/>表格在浏览器内解析，仅保存在此设备。</p>
      </div>:<div className="lab-stack">
        <div className="lab-sheet-summary">
          <FileSpreadsheet size={26}/><div><strong>{source.name}</strong>
          <p>{source.sheets.length} 张工作表 · {report?.fields.length||0} 个字段 · {report?.groups.length||0} 部作品 · {report?.total||0} 种卡牌</p></div>
          <button className="lab-inline" aria-expanded={showMap} onClick={()=>toggleMap(!showMap)}><Settings2 size={15}/>{showMap?'收起设置':'调整列对应'}</button>
        </div>
        {checked?.problem&&callout(checked.problem)}
        {!!report?.problems.length&&callout(report.problems.join('\n')+(report.count>report.problems.length?'\n另有 '+(report.count-report.problems.length)+' 个问题，请修改后重新选择文件。':''))}
        {showMap&&<MappingTools source={source} maps={maps} change={setMaps}/>}
        {report&&(!report.fields.includes('series')||showMap)&&<label className="lab-fallback">缺少作品名时使用
          <input value={fallback} maxLength={80} onChange={e=>name(e.target.value)} placeholder="默认按已知卡号或工作表名称区分"/>
        </label>}
        {report&&<Preview report={report}/>}
        {!!report?.warnings.length&&<div className="lab-notes">{report.warnings.map(w=><p key={w}>{w}</p>)}</div>}
      </div>}
      {error&&callout(error)}
    </div>
  </ModalBox>
}

function PoolMenu({w,change}:{w:Work;change:(w:Work)=>void}){
  const local=db.works.filter(w=>w.custom),catalog=db.works.filter(w=>!w.custom)
  const options=(works:Work[])=>works.map(v=>{
    const same=works.filter(x=>x.name===v.name)
    const suffix=same.length>1?' · 版本 '+(same.length-same.indexOf(v)):''
    return <option value={v.id} key={v.id}>{v.name+suffix+' · '+v.cards.length+' 种'}</option>
  })
  return <label className="lab-pool">
    {w.custom?<FileSpreadsheet size={17}/>:<Layers size={17}/>}
    <select aria-label="选择组牌作品" value={w.id} onChange={e=>change(db.titles.get(e.target.value)!)}>
      {!!local.length&&<optgroup label="我导入的卡表">{options(local)}</optgroup>}
      <optgroup label="官网索引">{options(catalog)}</optgroup>
    </select><ChevronDown size={16}/>
  </label>
}

function Illustration({card:c,small=false}:{card:Card;small?:boolean}){
  if(!c.sourceId||c.official)return <Picture c={c} small={small}/>
  const icons=[Zap,Grid2X2,Layers,Link2,ShieldCheck,Swords]
  const Symbol=icons[Array.from(c.id).reduce((s,k)=>s+k.charCodeAt(0),0)%icons.length]
  return <span aria-hidden="true" style={cssVar('lab-accent',HUES[c.color])} className={'lab-illustration'+(small?' compact':'')}>
    <span className="lab-card-power">{c.cost}</span>
    <Symbol size={small?21:28} strokeWidth={1.6}/>
    {!small&&<span className="lab-card-title">{c.name}</span>}
  </span>
}
function Candidate({p,active,pick}:{p:Plan;active:boolean;pick:()=>void}){
  const ref=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    if(!active||!ref.current?.parentElement)return
    const {current}=ref,box=current.parentElement
    if(!box||box.scrollWidth<=box.clientWidth)return
    box.scrollLeft=Math.max(0,current.offsetLeft-box.clientWidth/2+current.offsetWidth/2)
  },[active])
  return <button className="lab-candidate" style={cssVar('lab-accent',HUES[p.palette])} onClick={pick} ref={ref} aria-pressed={active}>
    <span className="lab-thumb">{p.core[0]?<Illustration card={p.core[0]} small/>:<Layers size={20}/>}</span>
    <span className="lab-candidate-name">
      <b><ColorDot color={p.palette}/><span>{p.label}</span></b>
      <small>{p.profile} · {p.mixed?'混色 · ':''}{p.stats?'体系牌 '+p.density+' 张':'候选 '+p.members.length+' 种'}</small>
    </span>
    <ChevronRight size={17}/>
  </button>
}
function BlankAction({w}:{w:Work}){
  const {choose}=useApp()
  return <button className="btn subtle" onClick={()=>choose(w)}><Layers size={17}/>去工坊查看卡池</button>
}
function PlanActions({p,other}:{p:Plan;other?:Deck}){
  const {keepPlan,load,launch,store}=useApp()
  const {deck}=p
  if(!deck)return null
  const incomplete=validate(db,deck,true).length>0
  const saved=store.saved.some(s=>s.name===deck.name&&s.series===deck.series&&s.format===deck.format&&JSON.stringify(s.cards)===JSON.stringify(deck.cards))
  return <div className="lab-actions">
    <button disabled={incomplete} className="btn primary" onClick={()=>load(deck,'已在工坊打开「'+deck.name+'」')}>用这套牌<ArrowRight size={16}/></button>
    <button className="btn subtle" disabled={saved||incomplete} onClick={()=>keepPlan(deck)}>{saved?<BookmarkCheck size={16}/>:<Bookmark size={16}/>}{saved?'已保存':'保存方案'}</button>
    <button className="btn subtle" disabled={incomplete} onClick={()=>launch(deck,'play',other)}><Swords size={16}/>人机练习</button>
    <button className="btn subtle" disabled={incomplete} onClick={()=>launch(deck,'auto',other)}><Bot size={17}/>AI 自对弈</button>
  </div>
}
function PlanHeader({p,w,other}:{p:Plan;w:Work;other?:Deck}){
  const {stats}=p
  return <div className="lab-highlight">
    <div className="lab-feature">
      <div className="lab-headline">
        <div className="lab-kicker"><span><ColorDot color={p.palette}/>{p.mixed?'混色':p.palette==='全'?'通用':p.palette+'色'}</span><span>{p.profile}构筑</span>{stats&&<em>{p.deck&&!validate(db,p.deck,true).length&&<Check size={14}/>}{stats.total} 张</em>}</div>
        <h2>{p.label}</h2>
        <p>{w.name} · {p.members.length} 种候选 · {p.pairs.length} 组联动</p>
      </div>
      <div className="lab-fan" aria-hidden="true">{p.core.slice(0,3).map(c=><span key={c.id}><Illustration card={c}/></span>)}</div>
    </div>
    {stats?<PlanActions p={p} other={other}/>:<BlankAction w={w}/>}
  </div>
}
function Curve({p}:{p:Plan}){
  const stats=p.stats
  if(!stats)return null
  return <div className="lab-curve">
    <div className="lab-curve-title"><h4>费用分布</h4><span>平均费用 {(stats.energy/stats.total).toFixed(2)}</span></div>
    <div className="lab-bars">
      {stats.powers.map((n,i)=><span key={i} aria-label={(i===7?'7 费及以上':i+' 费')+'共 '+n+' 张'}>
        <b>{n}</b><i style={{height:Math.max(2,n/Math.max(...stats.powers)*49)}}/><small>{i}{i===7?'+':''}</small>
      </span>)}
    </div>
  </div>
}
function PlanAnalytics({p}:{p:Plan}){
  const {stats}=p
  const triggers=stats?Object.entries(stats.triggers).filter(([key,n])=>n>0&&key):[]
  const byKeyword=new Map<string,number>()
  if(stats)for(const {card,qty} of stats.entries)for(const skill of cardModel(card).roles.filter(t=>t!=='基础')){
    byKeyword.set(skill,(byKeyword.get(skill)||0)+qty)
  }
  return <div className="lab-analysis">
    {stats&&<div className="lab-numbers">
      <div><span>体系牌占比</span><b>{pct(p.density/stats.total)}</b><small>{p.density} 张体系牌</small></div>
      <div><span>起手有零费产能</span><b>{pct(p.starter)}</b><small>初抽 7 张 · 不换牌</small></div>
      <div><span>触发牌占比</span><b>{pct(stats.triggered/stats.total)}</b><small>{stats.triggered} 张触发牌</small></div>
    </div>}
    <div className={'lab-columns'+(stats?'':' solo')}>
      <div className="lab-proof"><h4>为什么这样组</h4>
        {p.evidence.map((item,i)=><p key={i}><i/>{item}。</p>)}
      </div>
      <Curve p={p}/>
    </div>
    {stats&&!!byKeyword.size&&<div className="lab-terms"><h4>常见效果</h4>{[...byKeyword].sort((a,b)=>b[1]-a[1]).slice(0,7).map(([k,n])=><span key={k}>{k} <b>{n}</b></span>)}</div>}
    {stats&&!!triggers.length&&<div className="lab-terms"><h4>触发类型</h4>{triggers.map(([k,n])=><span key={k}>{k} <b>{n}</b></span>)}</div>}
  </div>
}

function ListRow({card,qty,inPlan}:{card:Card;qty:number;inPlan:boolean}){
  const {detail}=useApp()
  const [reveal,show]=useState(false)
  return <div className="lab-card-line">
    <button onClick={()=>show(!reveal)} aria-expanded={reveal}>
      <span className="lab-mini"><Illustration card={card} small/></span>
      <span className="lab-line-title"><b><ColorDot color={card.color}/>{card.name}</b><small>{displayId(card)}</small></span>
      {inPlan&&<span className="lab-line-theme">体系</span>}
      <span className="lab-line-kind">{card.kind}</span>
      <span>{card.cost} 费</span>
      <strong>{qty?'×'+qty:'—'}</strong>
      {reveal?<ChevronUp size={15}/>:<ChevronDown size={15}/>}
    </button>
    {reveal&&<div className="lab-line-detail">
      <p>{card.kind} · {card.ap} AP · {card.bp||'—'} BP · 产能 {card.gen}{card.trigger?' · '+card.trigger:''}{card.stock!==undefined?' · 持有 '+card.stock+' 张':''}</p>
      {!!card.traits.length&&<p>{card.traits.join(' / ')}</p>}
      {card.effect&&<p>{card.effect}</p>}
      {!!card.keywords.length&&<p>关键词 · {card.keywords.join(' / ')}</p>}
      {card.extraTrigger&&<p>触发 · {card.extraTrigger}</p>}
      <button className="link" onClick={()=>detail(card)}>查看卡效解读和数值模型 <ChevronRight size={14}/></button>
    </div>}
  </div>
}
function PlanList({p,all}:{p:Plan;all:boolean}){
  const [max,more]=useState(40)
  const {stats}=p
  const entries=useMemo(()=>{
    const source=!all&&p.stats?[...p.stats.entries]:p.members.map(card=>({card,qty:p.deck?.cards[card.id]||0}))
    return source.sort((a,b)=>a.card.cost-b.card.cost||b.qty-a.qty)
  },[p,all])
  return <div className="lab-deck-list">
    <p className="lab-instructions">{all||!stats?'共 '+p.members.length+' 种候选，右侧为入组数量':'角色 '+stats.kinds.角色+' · 场地 '+stats.kinds.场地+' · 事件 '+stats.kinds.事件+' · 另备 3 张 AP'}。点开可查看卡牌信息。</p>
    {entries.slice(0,max).map(({card,qty})=><ListRow key={card.id} card={card} qty={qty} inPlan={!all&&p.members.includes(card)}/>)}
    {entries.length>max&&<button onClick={()=>more(max+40)} className="lab-inline">继续查看<ChevronDown size={14}/></button>}
  </div>
}
function PairList({p}:{p:Plan}){
  const [max,more]=useState(20)
  const [seen,setSeen]=useState(7)
  const {detail}=useApp()
  const item=(c:Card)=><button className="lab-branch" onClick={()=>detail(c)}><b>{c.name} <em>×{p.deck?.cards[c.id]??0}</em></b><small>{c.cost} 费 · {displayId(c)}</small></button>
  return <div className="lab-pairs">
    <p className="lab-instructions">按点名、同名与数值推断，点卡名可核对效果。{p.deck?'概率指不换牌、不检索时，在前 '+seen+' 张中同时抽到两种卡，未计发动条件。':''}</p>
    {p.deck&&<label className="lab-sample"><span>查看前 {seen} 张</span><input type="range" min="7" max="25" value={seen} onChange={e=>setSeen(Number(e.target.value))}/><button type="button" className="link" onClick={()=>setSeen(7)}>起手 7 张</button></label>}
    {p.pairs.slice(0,max).map(({from,to,keyword})=><div key={from.id+':'+to.id}>
      {item(from)}<span><Link2 size={17}/>{keyword}{p.deck&&<b>{pct(jointProbability(50,p.deck.cards[from.id]||0,p.deck.cards[to.id]||0,seen))}</b>}</span>{item(to)}
    </div>)}
    {p.pairs.length>max&&<button className="lab-inline" onClick={()=>more(max+20)}>继续查看<ChevronDown size={14}/></button>}
  </div>
}
function PlanDetail({p,w,other}:{p:Plan;w:Work;other?:Deck}){
  const [view,setView]=useState(p.deck?'完整牌表':'方案分析')
  const edit=useTune(p)
  const current=edit.deck&&edit.changed?{...p,deck:edit.deck,stats:tally(db,edit.deck)}:p
  const choices=[...(p.deck?['完整牌表']:[]),'方案分析','体系候选',...(p.pairs.length?['联动关系']:[])]
  return <section className={'lab-detail'+(view==='完整牌表'?' tune-active':'')} style={cssVar('lab-accent',HUES[p.palette])}>
    <PlanHeader p={current} w={w} other={other}/>
    <div className="lab-view">
      {choices.map(label=><button key={label} aria-pressed={view===label} onClick={()=>setView(label)}>{label}</button>)}
    </div>
    {edit.changed&&view!=='完整牌表'&&<p className="lab-instructions" style={{padding:'10px 20px'}}>以下展示系统原始构筑。上方保存和练习使用你的微调版，实时概率见完整牌表。</p>}
    <div hidden={view!=='完整牌表'}>{p.deck&&<DeckTuner p={p} w={w} edit={edit}/>}</div>
    {view==='完整牌表'?null:view==='方案分析'?<PlanAnalytics p={p}/>:view==='联动关系'?<PairList p={p}/>:<PlanList p={p} all={view==='体系候选'} key={view}/>}
  </section>
}

export function Lab(){
  const {work,labId,labFocus,deck,forgetWork,importOpen,alert,choose,goModels}=useApp()
  const w=db.titles.get(labId)||work
  const [selection,choosePlan]=useState('')
  const [profile,prefer]=useState<'自动'|Profile>('自动')
  const plans=plansFor(db,w,deck.format,profile==='自动'?undefined:profile)
  const selected=plans.find(p=>p.key===selection)??plans[0]
  const opponent=plans.find(p=>p.deck&&p.palette!==selected?.palette)?.deck??plans.find(p=>p.deck&&p.key!==selected?.key)?.deck
  const cap=useMemo(()=>capacity(w.cards,deck.format),[w,deck.format])
  const [confirmation,confirm]=useState('')
  function change(v:Work){labFocus(v.id);choosePlan('');confirm('')}
  async function discard(){
    confirm('')
    try{await forgetWork(w)}
    catch{alert('移除失败，浏览器暂时无法修改本地存储')}
  }
  return <div className="lab-page">
    <div className="lab-title">
      <div><h1>智能组牌</h1><p>从特征和效果中识别体系，按持有数量与费用曲线生成卡组。</p></div>
      <div className="lab-top-actions"><TemplateLink/><button className="btn primary" onClick={()=>importOpen()}><Upload size={17}/>导入全卡表</button></div>
    </div>
    <div className="lab-toolbar">
      <div className="lab-work">
        <PoolMenu w={w} change={change}/>
        <button className="lab-inline" onClick={()=>goModels(w)}><ScanSearch size={15}/>模型拆解</button>
        <button className="lab-inline lab-open-work" onClick={()=>choose(w)} aria-label="在工坊查看该作品卡池">查看卡池<ArrowUpRight size={14}/></button>
        {w.custom&&<button className="lab-delete" aria-label="移除导入的作品" title="移除导入的作品" onClick={()=>confirm(w.id)}><Trash2 size={16}/></button>}
      </div>
      <div className="lab-style"><span>费用偏好</span><div className="lab-switch">{(['自动','均衡','低费','高费'] as const).map(label=><button key={label} aria-pressed={label===profile} onClick={()=>prefer(label)}>{label}</button>)}</div></div>
    </div>
    {w.custom&&confirmation===w.id&&<div className="lab-confirm" role="alert">
      <div>从此设备移除「{w.name}」及该版本的收藏？有存档或草稿在使用时会保留。</div>
      <button className="btn subtle" onClick={()=>confirm('')}>取消</button><button className="btn subtle" onClick={discard}>确认移除</button>
    </div>}
    {cap<MAIN&&callout('按当前持有量、同号和触发上限，主卡组最多可用 '+cap+' 张，还缺 '+(MAIN-cap)+' 张。可以先查看体系，再补充卡池。')}
    {!selected?<Empty icon={<FileSpreadsheet size={26}/>} headline="没有可用的主卡">
      <p>请检查持有数量和类型，AP 卡不会进入主卡组。</p>
      <button className="btn primary" onClick={()=>importOpen()}>重新导入卡表</button>
    </Empty>:<div className="lab-dashboard">
      <div className="lab-options">
        <div className="lab-count"><h3><Sparkles size={17}/>识别体系 <b>{plans.length}</b></h3><span>{plans.filter(p=>p.deck).length} 套构筑</span></div>
        <div className="lab-scroll">
          {plans.map(p=><Candidate key={p.key} p={p} active={p===selected} pick={()=>choosePlan(p.key)}/>)}
        </div>
      </div>
      <PlanDetail key={w.id+'-'+deck.format+'-'+selected.key+'-'+profile} p={selected} w={w} other={opponent||undefined}/>
    </div>}
    <div className="lab-footnote">
      <p><ShieldCheck size={16}/>构筑按{deck.format==='asia'?'亚洲限卡表':'基础规则'}校验，同一作品内优先组单色，最多展示 12 个方案。触发和复杂技能请核对原文。</p>
      <p><Swords size={16}/>对局室使用原创三路规则，从费用、战力和关键词映射练习技能。测试结果仅用于比较方案。</p>
    </div>
  </div>
}
