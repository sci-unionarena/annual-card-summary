import {Backup} from './Backup.tsx'
import {useMemo,useState,useRef, type ReactNode} from 'react'
import {
  ArrowRight,BookOpen,Check,ChevronRight,ClipboardCheck,Copy,Download,ExternalLink,
  FilePlus2,Folder,Heart,Layers,Library,Pencil,Plus,Redo2,RotateCcw,Save,
  Search,Settings2,Shuffle,Sparkles,Swords,Trash2,Undo2,Upload,
  type LucideIcon,
} from 'lucide-react'
import {useApp,db,fresh,filtered,type Filter} from './state.tsx'
import {
  artOf,displayId,capacity,clean,emptyDeck,tally,limitOf,blockReason,siteLink,dominant,validate,
  MAIN,HUES,TRIGGERS,TRIGGER_NAMES,CAPTIONS,RESTRICTIONS,EDITION,SOURCE,namesByKind,
  type Card,type Deck,type Color,type SavedDeck,
} from './cards.ts'
import {fill,selectColor,mainCopies,shuffle,probability,pct,PROFILES,type Profile} from './analysis.ts'
import {deckCode,copy,textList,jsonList,download,title} from './io.ts'
import {ModalBox,Picture,Qty,Empty,SearchField,SelectBox,ColorDot,selectedVersion,toggle,cssVar} from './ui.tsx'
import {EffectPanel} from './Effects.tsx'
import './dialogs.css'

const formatName=(key:Deck['format'])=>key==='asia'?'亚洲限卡':'基础规则'
const customName=(id:string)=>db.titles.get(id)?.custom?'导入 · '+id.slice(-4):id
const labels={new:'新建卡组',rename:'重命名卡组',save:'保存卡组',copy:'另存为新卡组'}
const retained='更换作品时会自动保留各自的草稿。'
const officialLink=(slug:string,label:string)=><a className="ds-source" href={SOURCE+slug} target="_blank" rel="noopener noreferrer">{label}<ExternalLink size={13}/></a>

function Choose(){
  const {work,store,choose,importOpen}=useApp()
  const [text,change]=useState('')
  const [scope,set]=useState('全部作品')
  const term=clean(text)
  const works=db.works.filter(w=>w.match.includes(term)&&(scope==='全部作品'||(scope==='已导入'?w.custom:!!store.drafts[w.id])))
  const pools=db.works.filter(w=>w.custom).length
  return <ModalBox title="切换作品" className="ds-picker" wide
    footer={<><span className="ds-note ds-wide-only">{retained}</span><button className="btn subtle" onClick={()=>importOpen()}><Upload size={16}/>导入卡表</button></>}>
    <SearchField value={text} onInput={change} placeholder="搜索作品名、英文名或作品代码" auto/>
    <div className="ds-scope">
      {['全部作品','有草稿','已导入'].map((s,i)=><button key={s} className={scope===s?'chosen':''} aria-pressed={scope===s} onClick={()=>set(s)}>{s}<span>{[db.works.length,Object.keys(store.drafts).length,pools][i]}</span></button>)}
    </div>
    {works.length?<div className="ds-works">
      {works.map(w=>{
        const draft=store.drafts[w.id]
        const qty=draft?tally(db,draft).total:0
        const active=w.id===work.id
        return <button className={'ds-work'+(active?' chosen':'')} aria-pressed={active} key={w.id} onClick={()=>choose(w)}>
          <span className="ds-initial" aria-hidden="true">{w.custom?<Library size={20}/>:w.id}</span>
          <span className="ds-meta"><b title={w.name}>{w.name}</b><small>{w.custom?'导入 '+w.id.slice(-4)+' · ':''}{w.cards.length} 种主卡{qty?' · 草稿 '+qty+'/50':!w.available?' · 未满 50 张':''}</small></span>
          {active?<Check size={17}/>:<ChevronRight size={15}/>}
        </button>
      })}
    </div>:<Empty icon={<Search/>} headline={term?'没有匹配的作品':'这里还没有作品'}><button className="link" onClick={()=>{set('全部作品');change('')}}>查看全部作品</button></Empty>}
  </ModalBox>
}

function NameDialog({kind}:{kind:keyof typeof labels}){
  const {deck,stats,saved,work,store,commit,close,save,load,alert,storageError}=useApp()
  const [name,setName]=useState(kind==='new'||deck.name==='未命名卡组'?'':kind==='copy'?title(deck.name+' · 副本'):deck.name)
  const [id,setId]=useState(work.id)
  const [separate,setSeparate]=useState(kind==='copy')
  const creating=kind==='new',renaming=kind==='rename'
  const previous=store.drafts[id]
  const submit=()=>{
    if(creating){load(emptyDeck(db.titles.get(id)!,title(name),deck.format),'已新建卡组');return}
    if(!name.trim())return
    if(renaming){
      if(commit({...deck,name:title(name),sample:false})){close();alert('草稿名称已更新',true)}
      return
    }
    save(name,separate)
  }
  return <ModalBox title={labels[kind]} className="ds-small" footer={<>
    <button className="btn subtle" onClick={close}>取消</button>
    <button className="btn primary" disabled={!creating&&!name.trim()} onClick={submit}>{creating?<Plus size={16}/>:renaming?<Check size={16}/>:<Save size={16}/>}{creating?'新建':renaming?'确定':separate?'另存为':'保存'}</button>
  </>}>
    <form className="ds-stack" onSubmit={e=>{e.preventDefault();submit()}}>
      {creating?<div className="ds-field"><span>选择作品</span>
        <SelectBox label="选择作品" value={id} change={setId} options={db.works.map(w=>[w.id,w.name+' · '+customName(w.id)])}/>
      </div>:<p className="ds-summary">{work.name}<span>{stats.total} / 50 张</span><span>{stats.ap} / 3 AP</span></p>}
      <label className="ds-field"><span>卡组名称<small>{name.length} / 40</small></span>
        <input type="text" data-focus="" value={name} onChange={e=>setName(e.target.value)} onFocus={e=>e.currentTarget.select()}
          autoComplete="off" placeholder={creating?'未命名卡组':'输入卡组名称'} maxLength={40}/>
      </label>
      {kind==='save'&&saved&&<label className="ds-check"><input type="checkbox" checked={separate} onChange={e=>setSeparate(e.target.checked)}/>另存副本，保留原卡组</label>}
      <div className="ds-note">
        {creating?(previous&&!previous.sample&&Object.keys(previous.cards).length?'当前作品未保存的改动会备份到「我的卡组」。':'创建一套空白卡组，稍后可随时改名。')
          :renaming?'这次修改只影响草稿。要更新已保存的卡组，请再点保存。'
          :saved&&!separate?'这将更新已保存的「'+saved.name+'」。'
          :'卡组保存在当前浏览器。跨设备使用时，请导出卡组文件。'}
      </div>
      {storageError&&<p className="ds-warning">{storageError}</p>}
    </form>
  </ModalBox>
}

function Confirm({deleting}:{deleting:boolean}){
  const {store,removeId,confirmRemove,deck,close,commit,setMode,alert,setTab}=useApp()
  const item=deleting?store.saved.find(s=>s.savedId===removeId):deck
  const run=()=>{
    if(deleting){confirmRemove();return}
    if(commit({...deck,cards:{},art:{},sample:false})){
      setMode('all');setTab('cards');close();alert('已清空主卡和行动点卡',true)
    }
  }
  const label=deleting?'删除存档':'清空卡组'
  return <ModalBox title={label} className="ds-small" footer={<><button className="btn subtle" onClick={close}>取消</button><button disabled={!item} className="btn ds-destructive" onClick={run}><Trash2 size={16}/>{deleting?'确认删除':'确认清空'}</button></>}>
    <p className="ds-paragraph">{deleting?'删除「'+item?.name+'」的存档？此操作无法撤销，已载入的草稿仍然保留。':'从「'+item?.name+'」的草稿中移除全部主卡和行动点卡？已保存的版本仍然保留。'}</p>
  </ModalBox>
}

type MenuItem=[string,LucideIcon,()=>void,boolean?,string?]
function Actions({items}:{items:MenuItem[]}){
  return <div className="ds-actions">{items.map(([label,Icon,go,disabled,extra])=>
    <button className={extra} key={label} onClick={go} disabled={disabled}><Icon size={18}/><span>{label}</span><ChevronRight size={16}/></button>)}</div>
}
function Navigation(){
  const {navigate,page,open,importOpen,goModels,work}=useApp()
  const routes=[['builder','组牌工坊',Layers],['lab','智能组牌',Sparkles],['shelf','我的卡组',Folder],['arena','对局室',Swords],['favorites','我的收藏',Heart]] as const
  const first:MenuItem[]=routes.map(([key,label,icon])=>[label,icon,()=>navigate(key),false,page===key?'chosen':''])
  return <ModalBox title="导航" className="ds-small ds-nav">
    <Actions items={first}/>
    <Actions items={[['导入卡表或卡组',Upload,()=>importOpen()],['新建卡组',FilePlus2,()=>open('new')],['模型拆解',Library,()=>goModels(work)],['组牌规则与帮助',BookOpen,()=>open('rules')]]}/>
  </ModalBox>
}
function DeckMenu(){
  const {deck,work,open,close,undo,canUndo,canRedo,stats,goLab,goModels,launch,importOpen}=useApp()
  const cancel=(redo=false)=>{undo(redo);close()}
  return <ModalBox title="卡组操作" className="ds-small ds-nav">
    <div className="ds-duet"><button className="btn subtle" disabled={!canUndo} onClick={()=>cancel()}><Undo2 size={16}/>撤销</button><button className="btn subtle" disabled={!canRedo} onClick={()=>cancel(true)}><Redo2 size={16}/>重做</button></div>
    <Actions items={[
      ['新建卡组',FilePlus2,()=>open('new')],['重命名',Pencil,()=>open('rename')],['另存为新卡组',Copy,()=>open('copy')],
      ['选择构筑规则 · '+formatName(deck.format),Settings2,()=>open('settings')],
    ]}/>
    <Actions items={[
      ['导入卡表或卡组',Upload,()=>importOpen()],['导出当前卡组',Download,()=>open('export')],
      ['模型拆解',Library,()=>goModels(work)],['查看作品体系',Sparkles,()=>goLab(work)],
      [stats.total===MAIN?'带入对局室':'智能补全至 50 张',stats.total===MAIN?Swords:Layers,()=>stats.total===MAIN?launch(deck):open('auto')],
    ]}/>
    <Actions items={[['清空卡组',Trash2,()=>open('clear'),!stats.entries.length,'danger']]}/>
  </ModalBox>
}
function Settings(){
  const {deck,open,close,commit,alert}=useApp()
  const [format,set]=useState<Deck['format']>(deck.format)
  const problems=validate(db,{...deck,format})
  function submit(){
    if(format===deck.format){close();return}
    if(commit({...deck,format,sample:false})){close();alert('已切换至'+formatName(format),true)}
  }
  return <ModalBox title="构筑规则" className="ds-small" footer={<>
    <button className="ds-source" onClick={()=>open('rules')}>查看规则</button>
    <button className="btn primary" disabled={!!problems.length} onClick={submit}><Check size={16}/>应用规则</button>
  </>}>
    <div className="ds-stack">
      {(['asia','basic'] as const).map(key=>
        <button key={key} className={'ds-rule-option'+(key===format?' chosen':'')} aria-pressed={key===format} onClick={()=>set(key)}>
          <span><b>{formatName(key)}</b><small>{key==='asia'?'按基础规则组牌，同时应用亚洲版限卡表。':'检查作品、张数、卡面同号上限和受限触发。'}</small></span>
          {key===format&&<Check size={19}/>}
        </button>
      )}
      {problems.length>0&&<div className="ds-warning"><b>请先调整以下卡牌</b>{problems.map(p=><div key={p}>{p}</div>)}</div>}
      <p className="ds-note">仅调整这套卡组。导入表格中的持有数量和同号上限仍然生效。</p>
    </div>
  </ModalBox>
}

function Rules(){
  const {deck,open}=useApp()
  const builtIn=db.works.filter(w=>!w.custom)
  return <ModalBox title="组牌规则与帮助" wide className="ds-rules" footer={<>
    <span className="ds-note">当前使用{formatName(deck.format)}</span><button className="btn subtle" onClick={()=>open('settings')}><Settings2 size={16}/>切换规则</button>
  </>}>
    <div className="ds-stack">
      <div className="ds-facts">
        <span><b>50</b>同一作品主卡</span>
        <span><b>3</b>另备行动点卡</span>
        <span><b>4</b>通常同号上限</span>
      </div>
      <section><h3>构筑检查</h3><p>不同印刷版本共用卡号上限，卡面另有规定时按已收录的例外处理。名称相同但卡号不同的卡牌分别计数。COLOR、SPECIAL、FINAL 每种触发各最多 4 张。</p>
        <p>草稿可不足 50 张。行动点卡可跨作品选择，未选满的部分导出时会提示另备通用 AP。自定义卡表请检查卡号、触发类型和数量上限。</p></section>
      <details><summary>亚洲版限卡表 · {Object.keys(RESTRICTIONS).length} 种</summary>
        <div className="ds-restrictions">{Object.entries(RESTRICTIONS).map(([id,n])=><div key={id}><code>{id}</code><span>{db.byId.get(id)?.name}</span><b>限 {n}</b></div>)}</div>
      </details>
      <section><h3>自动组牌与对局</h3>
        <p>从「导入卡表」读取 Excel 或 CSV，按特征、效果与同名关系识别体系。「智能补全」保留草稿，按费用曲线、产能及触发分布补满 50 张。</p>
        <p>对局室采用原创的六轮三路规则，卡牌按数值和关键词转换为练习技能。AI 在浏览器内计算建议与出牌，你的纠正用于相似局面的偏好调整。对局结果仅反映练习规则下的表现。</p></section>
      <section><h3>存档与快捷键</h3>
        <p>卡表、草稿、卡组和对局记录仅保存在当前浏览器，清除网站数据后可能丢失。换设备时，请先备份卡组并保留原始卡表。</p>
        <div className="ds-shortcuts"><span><kbd>/</kbd> 搜索</span><span><kbd>Ctrl / ⌘ + S</kbd> 保存</span><span><kbd>Ctrl / ⌘ + Z</kbd> 撤销</span></div>
      </section>
      <section><h3>卡表来源</h3>
        <p>非官方工具 · {EDITION} 整理。内置 {builtIn.length} 部作品、{builtIn.reduce((n,w)=>n+w.cards.length,0).toLocaleString()} 种主卡，参考日版及亚洲繁中官网。部分中文名为整理译名，关键词仅供检索。在线卡图与原文归相应权利人所有。不同地区可用卡池和限卡会变化，参加赛事前请核对当地最新规定。</p>
        <div className="ds-links">{officialLink('/jp/cardlist/','日版卡表')}{officialLink('/tc/cardlist/','繁中卡表')}{officialLink('/tc/rules/limited.php','亚洲版限卡表')}</div>
      </section>
    </div>
  </ModalBox>
}

function Detail({c}:{c:Card}){
  const {deck,stats,choose,store,fav,filter,commit,alert,refine,navigate,page}=useApp()
  const known=!c.sourceId||!!c.official
  const ap=c.kind==='AP'
  const work=db.titles.get(c.series)!
  const held=deck.cards[c.id]||0
  const current=selectedVersion(c,deck)
  const [print,pick]=useState(()=>!held&&filter.pack&&page==='builder'&&c.prints.find(p=>p.code.startsWith(filter.pack+'/'))||current)
  const [zoom,setZoom]=useState(false)
  const heart=store.favorites.includes(c.id)
  const cap=limitOf(c,deck.format)
  const blocked=blockReason(deck,stats,c)
  const compatible=deck.series===c.series||ap
  const useVersion=()=>{
    if(commit({...deck,art:{...deck.art,[c.id]:print.code},sample:false}))alert('已切换此卡的展示版本',true)
  }
  const tag=(t:string,key:'trait'|'skill')=><button key={t} className="ds-tag" disabled={!compatible||ap} title={compatible?'筛选'+t:undefined} onClick={()=>{
    refine({...fresh,[key]:t});navigate('builder')
  }}>{t}</button>
  return <ModalBox title="卡牌详情" wide className="ds-detail" footer={<>
    <button className={'ds-fav'+(heart?' chosen':'')} aria-pressed={heart} onClick={()=>fav(c)}><Heart size={18} fill={heart?'currentColor':'none'}/>{heart?'已收藏':'收藏'}</button>
    {compatible?<><span className="ds-note ds-wide-only">卡组中</span><Qty c={c} v={print} large/></>:
      <button className="btn primary" onClick={()=>choose(work)}>切换至此作品<ArrowRight size={16}/></button>}
  </>}>
    <div className={'ds-card-info'+(zoom?' enlarged':'')} style={cssVar('accent',HUES[c.color])}>
      <div>
        <button className="ds-portrait" aria-pressed={zoom} aria-label={zoom?'缩小卡图':'放大卡图'} title={zoom?'缩小卡图':'放大卡图'} onClick={()=>setZoom(!zoom)}><Picture c={c} v={print} eager/></button>
        {c.prints.length>1&&<div className="ds-print-pick">
          <span>印刷版本 · {c.prints.length}</span>
          <SelectBox label="印刷版本" value={print.code} options={c.prints.map(p=>[p.code,p.rarity+' · '+p.code])} change={code=>pick(artOf(c,code))}/>
          {!!held&&print.code!==current.code&&<button className="ds-source" onClick={useVersion}>将卡组内的 {held} 张换为此版本</button>}
        </div>}
      </div>
      <div className="ds-card-copy">
        <div className="ds-card-intro"><ColorDot color={c.color}/>{work.name}<span>·</span>{ap?'行动点卡':(c.color==='全'?'通用':c.color+'色')+' '+namesByKind[c.kind]}{print.rarity!=='EDIT'&&<b>{print.rarity}</b>}</div>
        <h2>{c.name}</h2>
        {c.original!==c.name&&<p className="ds-original">{c.original}</p>}
        <p className="ds-id"><code>{known?print.code:displayId(c)}</code></p>
        {!ap&&<div className="ds-facts compact">
          <span><b>{c.cost}</b>费用</span><span><b>{c.ap}</b>AP</span>
          <span><b>{c.bp||'—'}</b>BP</span><span><b>{c.gen}</b>产能</span>
        </div>}
        {!c.effect&&!c.reviewed&&!!c.cues?.length&&<section><h4>官网检索线索</h4><p>{c.cues.join('、')}</p></section>}
        {c.effect&&<section className="ds-effect-text"><h4>{c.reviewed?'效果简析':'导入效果原文'}</h4><p>{c.effect}</p></section>}
        {c.group&&<section><h4>所属体系</h4><p>{c.group}</p></section>}
        {!!c.traits.length&&<section><h4>特征</h4><div className="ds-chipline">{c.traits.map(t=>tag(t,'trait'))}</div></section>}
        {!!c.keywords.length&&<section><h4>关键词</h4><div className="ds-chipline">{c.keywords.map(t=>tag(t,'skill'))}</div></section>}
        {!ap&&(c.trigger||c.extraTrigger)&&<section className="ds-trigger"><h4>{c.trigger?c.trigger+' · '+TRIGGER_NAMES[c.trigger]:'触发效果'}</h4><p>{c.extraTrigger||CAPTIONS[c.trigger]}</p></section>}
        <div className="ds-caps"><span>{ap?'行动点卡上限':'同号上限'} {cap} 张</span>
          {c.stock!==undefined&&<span>持有 {c.stock} 张</span>}
          {known&&<a className="ds-source" target="_blank" rel="noopener noreferrer" href={siteLink(print)}>官网原文{print.tc?'（繁中）':'（日）'}<ExternalLink size={13}/></a>}
        </div>
        {blocked&&<div className="ds-warning">{blocked}</div>}
      </div>
    </div>
    <EffectPanel card={c}/>
  </ModalBox>
}

function FieldRow({name,children}:{name:string;children:ReactNode}){
  return <div className="ds-field"><span>{name}</span><div className="ds-chipline">{children}</div></div>
}
function Filters(){
  const {filter,refine,work,deck,store,sort,close}=useApp()
  const [f,set]=useState<Filter>(filter)
  const patch=(partial:Partial<Filter>)=>set(old=>({...old,...partial}))
  const cards=work.cards
  const data=useMemo(()=>{
    const union=(read:(c:Card)=>string[])=>[...new Set(cards.flatMap(read))].sort((a,b)=>a.localeCompare(b,'zh'))
    return {
      traits:union(c=>c.traits),skills:union(c=>c.keywords),rarities:union(c=>c.prints.map(p=>p.rarity)).filter(r=>r!=='EDIT'),
      ap:[...new Set(cards.map(c=>c.ap))].sort((a,b)=>a-b),
      triggers:TRIGGERS.filter(t=>cards.some(c=>c.trigger===t)),
      bp:[1000,2000,3000,3500,4000,4500,5000,6000].filter(n=>cards.some(c=>c.bp>=n)),
    }
  },[cards])
  const count=filtered(work,f,store.favorites,deck,sort).length
  const chip=(key:string|number,label:string|number,active:boolean,act:()=>void)=>
    <button key={key} className={'ds-chip'+(active?' chosen':'')} aria-pressed={active} onClick={act}>{label}</button>
  const apOnly=f.kind==='AP'
  function reset(){set({...fresh,kind:f.kind,text:f.text,colors:f.colors})}
  return <ModalBox title="筛选卡牌" className="ds-filters" footer={<>
    <button className="ds-source" onClick={reset}><RotateCcw size={15}/>重置条件</button>
    <button className="btn primary" onClick={()=>{refine(f);close()}}>查看 {count} 种卡牌</button>
  </>}>
    <div className="ds-stack">
      <FieldRow name="卡牌范围">
        {chip('fav','仅看收藏',f.favorite,()=>patch({favorite:!f.favorite}))}
        {chip('used','已加入卡组',f.added,()=>patch({added:!f.added}))}
      </FieldRow>
      {!apOnly&&<>
        <FieldRow name="所需能量">{Array.from({length:8},(_,i)=>chip(i,i===7?'7+':i,f.energy.includes(i),()=>patch({energy:toggle(f.energy,i)})))}</FieldRow>
        <div className="ds-filter-grid">
          <FieldRow name="消耗 AP">{data.ap.map(i=>chip(i,i,f.ap.includes(i),()=>patch({ap:toggle(f.ap,i)})))}</FieldRow>
          <div className="ds-field"><span>最低 BP</span>
            <SelectBox label="最低 BP" value={String(f.bp)} change={v=>patch({bp:+v})} options={[['0','不限'],...data.bp.map(n=>[String(n),n+' 以上'] as [string,string])]}/>
          </div>
        </div>
        <FieldRow name="触发类型">{data.triggers.map(k=>chip(k,k,f.triggers.includes(k),()=>patch({triggers:toggle(f.triggers,k)})))}
          {chip('none','无触发',f.triggers.includes(''),()=>patch({triggers:toggle(f.triggers,'')}))}</FieldRow>
        {!!data.rarities.length&&<FieldRow name="稀有度">{data.rarities.map(r=>chip(r,r,f.rarities.includes(r),()=>patch({rarities:toggle(f.rarities,r)})))}</FieldRow>}
        <div className="ds-filter-grid">
          <div className="ds-field"><span>特征</span><SelectBox value={f.trait} change={v=>patch({trait:v})} options={[['','全部特征'],...data.traits]} label="特征"/></div>
          <div className="ds-field"><span>关键词</span><SelectBox value={f.skill} change={v=>patch({skill:v})} options={[['','全部关键词'],...data.skills]} label="关键词"/></div>
        </div>
      </>}
      {!!work.sets.length&&<div className="ds-field"><span>收录卡包</span><SelectBox label="收录卡包" value={f.pack} change={v=>patch({pack:v})} options={[['','全部卡包'],...work.sets]}/></div>}
      {apOnly&&<p className="ds-note">行动点卡只按卡牌范围、卡包和搜索词筛选。</p>}
      {count===0&&<p className="ds-warning">没有符合条件的卡。可减少限制，或返回工坊调整搜索词、类型和颜色。</p>}
    </div>
  </ModalBox>
}

function AutoFill(){
  const {deck,stats,work,commit,close,alert,setMode,setTab,goLab,launch}=useApp()
  const [color,setColor]=useState<Color>(()=>selectColor(db,deck))
  const [profile,setProfile]=useState<Profile>('均衡')
  const [mixed,setMixed]=useState(false)
  const suggestion=useMemo(()=>fill(db,deck,color,profile,{mixed}),[deck,color,profile,mixed])
  const list=suggestion?.stats.entries.filter(e=>!!suggestion.changes[e.card.id]).sort((a,b)=>a.card.cost-b.card.cost)||[]
  const max=capacity(work.cards,deck.format)
  const apply=()=>{
    if(!suggestion||!commit(suggestion.deck))return
    setMode('all');setTab('cards');close();alert('已补入 '+suggestion.added+' 张，主卡组共 50 张',true)
  }
  const colors=work.colors
  const containsMix=!!suggestion&&colors.filter(c=>suggestion.stats.colors[c]>0).length>1
  return <ModalBox title="智能补全" className="ds-fill" wide footer={<>
    <button className="ds-source" onClick={()=>goLab(work)}><Sparkles size={16}/>查看体系</button>
    {stats.total===MAIN?<button className="btn primary" onClick={()=>launch(deck)}>进入对局室</button>:
      <button className="btn primary" disabled={!suggestion} onClick={apply}><Check size={16}/>应用补全{suggestion?' · +'+suggestion.added+' 张':''}</button>}
  </>}>
    <div className="ds-stack">
      <p className="ds-note">保留已有的 {stats.total} 张主卡和 {stats.ap} 张行动点卡。按费用曲线、特征联动和触发分布选牌。</p>
      <div className="ds-options">
        {!!colors.length&&<FieldRow name="补牌主色">{colors.map(v=>
          <button className={'ds-chip'+(v===color?' chosen':'')} key={v} aria-pressed={v===color} onClick={()=>setColor(v)}><ColorDot color={v}/>{v}</button>
        )}</FieldRow>}
        <FieldRow name="曲线偏好">{(Object.keys(PROFILES) as Profile[]).map(v=>
          <button className={'ds-chip'+(v===profile?' chosen':'')} key={v} aria-pressed={v===profile} onClick={()=>setProfile(v)}>{v}</button>
        )}</FieldRow>
      </div>
      {colors.length>1&&<label className="ds-check"><input type="checkbox" checked={mixed} onChange={e=>setMixed(e.target.checked)}/>允许补入其他颜色</label>}
      {suggestion?<div className="ds-stack">
        <div className="ds-facts">
          <span><b>{suggestion.stats.producers}</b>零费产能牌</span>
          <span><b>{pct(probability(MAIN,suggestion.stats.producers))}</b>起手至少一张</span>
          <span><b>{suggestion.stats.triggered}</b>触发卡</span>
        </div>
        {containsMix&&<p className="ds-warning">补全后有多种颜色，请检查不同颜色的产能需求。</p>}
        <div className="ds-suggest-heading"><b>新增 {list.length} 种卡牌</b><span>补入数量 / 合计</span></div>
        <div className="ds-suggest-list">{list.map(({card,qty})=>
          <div key={card.id} className="ds-suggest-item">
            <Picture c={card} small/>
            <span className="ds-meta"><b>{card.name}</b><small>{displayId(card)} · {card.cost} 费</small></span>
            <strong>+{suggestion.changes[card.id]}</strong><span> / {qty}</span>
          </div>)}
        </div>
      </div>:<div className="ds-warning">
        {stats.total===MAIN?'当前主卡组已满 50 张。':max<MAIN?'考虑库存与触发限制后，此作品最多可用 '+max+' 张主卡，还差 '+(MAIN-max)+' 张。':'所选主色的可用卡牌不足。请切换主色或允许补入其他颜色。'}
      </div>}
    </div>
  </ModalBox>
}

const isProducer=(c:Card)=>c.cost===0&&c.ap===1&&c.gen>0&&c.kind!=='事件'
function Draw(){
  const {stats,open}=useApp()
  const [stack,deal]=useState(()=>shuffle(mainCopies(stats)))
  const [redrawn,redraw]=useState(false)
  const [enlarged,enlarge]=useState(-1)
  const hand=redrawn?stack.slice(7,14):stack.slice(0,7)
  const n=hand.filter(isProducer).length
  const [trial,setTrial]=useState(1)
  const retry=()=>{deal(shuffle(mainCopies(stats)));enlarge(-1);redraw(false);setTrial(i=>i+1)}
  const change=()=>{redraw(true);enlarge(-1)}
  return <ModalBox title="起手试抽" wide className="ds-deal" footer={stats.total>=7?<><button className="btn subtle" disabled={redrawn||stats.total<14} onClick={change}><RotateCcw size={16}/>{redrawn?'本次已换牌':'换牌一次'}</button>
    <button className="btn primary" onClick={retry}><Shuffle size={16}/>重新试抽</button></>:<button className="btn primary" onClick={()=>open('auto')}>智能补全</button>}>
    {stats.total<7?<Empty icon={<Layers/>} headline="主卡不足 7 张"><p className="ds-note">请先在工坊补入 {7-stats.total} 张主卡，或使用智能补全。</p></Empty>:
      <div className="ds-stack">
        <p className="ds-summary">第 {trial} 次试抽<span>{redrawn?'换牌后':'初始手牌'}</span><span>零费产能牌 {n} 张</span></p>
        <div className="ds-hand" key={trial+'-'+redrawn}>{hand.map((c,i)=>
          <button key={i} aria-pressed={enlarged===i} className={isProducer(c)?'producer':''} style={cssVar('index',i)} onClick={()=>enlarge(enlarged===i?-1:i)}>
            <Picture c={c} eager/><b>{c.name}</b><span>{c.cost} 费 · {c.gen} 产能</span>
          </button>)}
        </div>
        {enlarged>=0&&<div className="ds-hand-preview">
          <button onClick={()=>enlarge(-1)} aria-label="收起卡牌"><Picture c={hand[enlarged]}/></button>
          <div><h3>{hand[enlarged].name}</h3><code>{displayId(hand[enlarged])}</code>
            <p>{hand[enlarged].cost} 费 · {hand[enlarged].ap} AP · {hand[enlarged].bp} BP</p>
            <p>{hand[enlarged].effect||hand[enlarged].keywords.join(' · ')}</p>
            <button className="ds-source" onClick={()=>enlarge(-1)}>收起卡牌</button>
          </div>
        </div>}
        <div className="ds-facts">
          <span><b>{stats.producers}/{stats.total}</b>零费产能牌</span>
          <span><b>{pct(probability(stats.total,stats.producers))}</b>起手至少 1 张</span>
          <span><b>{pct(probability(stats.total,stats.producers,1,7,true))}</b>允许换牌后</span>
        </div>
        <p className="ds-note">绿色标注的是消耗 1 AP 的零费产能角色或场地。若起手没有这类牌，允许换牌时先搁置原手牌，从剩余牌库再抽 7 张。概率按此策略计算。</p>
        {stats.total<MAIN&&<p className="ds-warning">草稿只有 {stats.total} 张主卡，试抽和概率按当前张数计算。{stats.total<14&&'至少 14 张才可换牌。'}</p>}
      </div>}
  </ModalBox>
}

function Export(){
  const {deck,stats,work,alert}=useApp()
  const [type,setType]=useState(stats.entries.length?'文本牌表':'JSON')
  const output=type==='组牌码'?deckCode(deck):type==='JSON'?jsonList(deck):textList(db,deck)
  const area=useRef<HTMLTextAreaElement>(null)
  const [done,setDone]=useState('')
  const clipboard=async()=>{
    const success=await copy(output)
    if(success){setDone(type);alert('已复制'+type)}
    else{area.current?.select();alert('内容已选中，请手动复制')}
  }
  const saveFile=()=>download(deck.name+(type==='JSON'?'.json':type==='组牌码'?'-组牌码.txt':'.txt'),output,type==='JSON'?'application/json;charset=utf-8':undefined)
  return <ModalBox title="导出卡组" className="ds-export" footer={<>
    <button className="btn subtle" onClick={saveFile}><Download size={16}/>下载文件</button>
    <button className="btn primary" onClick={clipboard}>{done===type?<ClipboardCheck size={16}/>:<Copy size={16}/>}{done===type?'已复制':'复制'+type}</button>
  </>}>
    <div className="ds-stack">
      <p className="ds-summary">{deck.name}<span>主卡 {stats.total}/50</span><span>AP {stats.ap}/3</span></p>
      <div className="ds-scope">{['文本牌表','组牌码','JSON'].map(k=>
        <button className={type===k?'chosen':''} disabled={k==='文本牌表'&&!stats.entries.length} key={k} onClick={()=>setType(k)} aria-pressed={type===k}>{k}</button>)}</div>
      <textarea key={type} readOnly ref={area} value={output} aria-label={type} onFocus={e=>e.currentTarget.select()} spellCheck={false}/>
      <p className="ds-note">{type==='文本牌表'?'按卡号列出数量与名称，适合直接阅读。':type==='JSON'?'保留每张牌的数量和已选印刷版本，适合备份。':'可在「导入卡表」的卡组入口粘贴此代码。此代码仅供本工具使用。'}</p>
      {(work.custom||stats.entries.some(e=>!!e.card.sourceId))&&<p className="ds-warning">包含导入的卡牌。请保留原始全卡表，跨设备恢复时先导入同一份卡表，再导入组牌码或 JSON。</p>}
    </div>
  </ModalBox>
}

export function Dialogs(){
  const {modal,selected}=useApp()
  switch(modal){
    case 'new':case 'save':case 'copy':case 'rename':return <NameDialog key={modal} kind={modal}/>
    case 'choose':return <Choose/>
    case 'remove':case 'clear':return <Confirm deleting={modal==='remove'}/>
    case 'menu':return <DeckMenu/>
    case 'navigation':return <Navigation/>
    case 'rules':case 'help':return <Rules/>
    case 'settings':return <Settings/>
    case 'detail':return selected?<Detail key={selected.id} c={selected}/>:null
    case 'filters':return <Filters/>
    case 'auto':return <AutoFill/>
    case 'draw':return <Draw/>
    case 'export':case 'list':return <Export/>
    default:return null
  }
}

function StoredDeck({item}:{item:SavedDeck}){
  const {launch,load,duplicate,open,remove}=useApp()
  const w=db.titles.get(item.series)!
  const s=tally(db,item)
  const complete=s.total===MAIN
  const tone=dominant(s)
  const picks=s.entries.filter(e=>e.card.kind!=='AP').sort((a,b)=>b.qty-a.qty||b.card.bp-a.card.bp).slice(0,3)
  const handleDelete=()=>{remove(item.savedId);open('remove')}
  const date=new Date(item.date).toLocaleDateString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit'})
  return <article className="ds-saved" style={cssVar('accent',HUES[tone||'紫'])}>
    <button className="ds-saved-main" aria-label={'载入 '+item.name} onClick={()=>load(item)}>
      <span className="ds-covers">
        {!picks.length?<Layers size={38}/>:picks.map(({card},i)=>
          <span key={card.id} style={cssVar('order',i)}><Picture c={card} v={selectedVersion(card,item)} small/></span>)}
      </span>
      <span className="ds-saved-info">
        <span>{tone&&<ColorDot color={tone}/>}{w.name}</span>
        <b title={item.name}>{item.name}</b>
        <small>{s.total} / 50 张 · {s.ap} AP · {formatName(item.format)}</small>
        <small>{date} 保存</small>
      </span>
      <ChevronRight size={18}/>
    </button>
    <div className="ds-saved-footer">
      <button className="icon plain" aria-label={'创建副本 '+item.name} onClick={()=>duplicate(item)} title="创建副本"><Copy size={16}/></button>
      <button className="icon plain ds-erase" aria-label={'删除 '+item.name} onClick={handleDelete} title="删除存档"><Trash2 size={16}/></button>
      <span className="grow"/>
      {complete&&<button className="btn subtle" onClick={()=>launch(item)}><Swords size={15}/>练习</button>}
      <button className="btn primary" onClick={()=>load(item)}>{complete?'编辑':'继续组牌'}<ArrowRight size={15}/></button>
    </div>
  </article>
}
export function Shelf(){
  const {store,open,importOpen,navigate}=useApp()
  const [text,change]=useState('')
  const [scope,set]=useState('全部卡组')
  const saved=store.saved
  const count=saved.filter(d=>tally(db,d).total===MAIN).length
  const term=clean(text)
  const visible=saved.filter(d=>{
    if(!clean(d.name).includes(term)&&!db.titles.get(d.series)?.match.includes(term))return false
    return scope==='全部卡组'||(tally(db,d).total===MAIN)===(scope==='已完成')
  })
  return <div className="ds-shelf">
    <div className="ds-shelf-title">
      <div><div className="ds-eyebrow">DECK LIBRARY</div><h1>我的卡组</h1></div>
      <div className="ds-shelf-actions"><button className="btn subtle" onClick={()=>importOpen()}><Upload size={16}/>导入</button>
        <button className="btn primary" onClick={()=>open('new')}><Plus size={18}/>新建卡组</button></div>
    </div>
    {saved.length?<><div className="ds-shelf-filter">
      <div className="ds-scope">{['全部卡组','已完成','未完成'].map((key,i)=>
        <button className={key===scope?'chosen':''} aria-pressed={key===scope} key={key} onClick={()=>set(key)}>{key}<span>{[saved.length,count,saved.length-count][i]}</span></button>)}</div>
      <SearchField value={text} onInput={change} placeholder="搜索卡组或作品"/>
    </div>
    {visible.length?<div className="ds-shelf-grid">{visible.map(item=><StoredDeck key={item.savedId} item={item}/>)}</div>:
      <Empty icon={<Search/>} headline="没有匹配的卡组"><button className="link" onClick={()=>{set('全部卡组');change('')}}>查看全部卡组</button></Empty>}
    <p className="ds-note">卡组保存在当前浏览器。重要构筑请另外导出备份。</p></>:
      <div className="ds-vacant"><Empty icon={<Folder size={30}/>} headline="还没有保存的卡组">
        <p>在工坊保存草稿，或从智能组牌中选一套构筑。</p>
        <div className="ds-shelf-actions"><button className="btn subtle" onClick={()=>navigate('builder')}><Layers size={16}/>组牌工坊</button><button className="btn primary" onClick={()=>navigate('lab')}><Sparkles size={16}/>智能组牌</button></div>
      </Empty></div>}
    <Backup/>
  </div>
}
