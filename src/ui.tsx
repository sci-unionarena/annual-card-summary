import {mappedSkill} from './battle.ts'
import {useState,useRef,useEffect,type ReactNode,type CSSProperties} from 'react'
import {BookOpen,Check,ChevronDown,CircleHelp,Copy,FolderClosed,Heart,Layers,Menu,Plus,Save,Sparkles,Swords,Upload,X,Minus,ImageOff,LayoutGrid,Star,Bookmark,Library,Search,ArrowLeft,ChartColumn,FileDown} from 'lucide-react'
import {useApp,db} from './state.tsx'
import {artOf,displayId,imageLink,limitOf,blockReason,HUES,TRIGGER_NAMES,fileName,type Card,type Print,type Work,type Deck} from './cards.ts'
export const hosted=document.documentElement.dataset.online==='yes'
export function Logo(){
  return <span className="brand"><svg className="logomark" width="43" height="42" viewBox="0 0 48 46" fill="none" aria-hidden="true">
    <defs><linearGradient id="logo1" x1="11" x2="38" y1="2" y2="43" gradientUnits="userSpaceOnUse"><stop stopColor="#d6beff"/><stop offset=".47" stopColor="#aa76ff"/><stop offset="1" stopColor="#6445f3"/></linearGradient></defs>
    <path d="M7.1 7.2 15.8 3l-4.9 11.7-6.4 16L1 12.9a5 5 0 0 1 2.8-4.3Z" fill="#7351dd"/>
    <path d="M17.95 3h8.9L13.8 35.4l-7.4-3.1L17.95 3Z" fill="url(#logo1)"/>
    <path d="m31.6 2.4 12.7 5.1c2 .8 3 3 2.1 5l-11.6 28c-.8 2-3 2.9-5 2.15L17.2 37.3z" fill="url(#logo1)"/>
    <path d="m33 11.2-1.6 10.1 5.6-.8-10.7 13.1 1.6-10.3-5.05.88z" fill="white"/>
  </svg><span className="wordmark"><b>携战之境</b><small>UNION ARENA</small></span></span>
}
export function Header(){
  const {navigate,page,open,importOpen,modal,deck}=useApp()
  const tabs=[['builder','组牌工坊',Layers],['lab','智能组牌',Sparkles],['shelf','我的卡组',FolderClosed],['arena','对局室',Swords]] as const
  return <header className="top"><div className="frame top-inner">
    <button className="brand-link" onClick={()=>navigate('builder')} aria-label="携战之境首页"><Logo/></button>
    <nav className="main-nav" aria-label="主导航">
      {tabs.map(([p,label,Icon])=><button key={p} aria-current={page===p?'page':undefined} className={page===p?'active':''} onClick={()=>navigate(p)}><Icon size={18}/>{label}</button>)}
    </nav>
    <div className="top-actions">
      <button className={'icon plain hide-small '+(page==='favorites'?'violet':'')} aria-label="我的收藏" title="我的收藏" onClick={()=>navigate('favorites')}><Heart size={20} fill={page==='favorites'?'currentColor':'none'}/></button>
      <button className="icon plain hide-small" onClick={()=>open('rules')} aria-label="组牌规则" title="组牌规则"><CircleHelp size={20}/></button>
      <i className="v-line hide-small"/>
      <button className="btn subtle top-import" onClick={()=>importOpen()}><Upload size={17}/><span>导入<span className="nav-long">卡表</span></span></button>
      {page==='builder'?<button className="btn primary top-save" onClick={()=>open('save')}><Save size={17}/><span>保存<span className="nav-long">卡组</span></span></button>:<button className="btn primary top-return" onClick={()=>navigate('builder')}><ArrowLeft size={16}/>工坊</button>}
      <button className="icon mobile-menu" aria-label="打开导航" onClick={()=>open('navigation')}><Menu size={24}/></button>
    </div>
  </div></header>
}
export function Empty({icon,headline,children}:{icon:ReactNode;headline:string;children?:ReactNode}){
  return <div className="empty"><div className="empty-icon">{icon}</div><h3>{headline}</h3>{children}</div>
}
export function ModalBox({children,title,wide=false,className='',footer,back}:{children:ReactNode;title:string;wide?:boolean;className?:string;footer?:ReactNode;back?:()=>void}){
  const {close}=useApp()
  const node=useRef<HTMLDialogElement>(null)
  const start=useRef(false)
  useEffect(()=>{
    const el=node.current
    if(!el)return
    const focus=document.activeElement as HTMLElement|null
    el.showModal()
    document.documentElement.classList.add('modal-on')
    ;(el.querySelector('[data-focus]')as HTMLElement|null)?.focus({preventScroll:true})
    return ()=>{
      el.close()
      document.documentElement.classList.remove('modal-on')
      if(focus?.isConnected)focus.focus({preventScroll:true})
    }
  },[])
  const dismiss=back??close
  return <dialog ref={node} className={'popup '+className+(wide?' wide':'')} aria-label={title}
    onCancel={evt=>{evt.preventDefault();dismiss()}}
    onPointerDown={e=>start.current=e.target===e.currentTarget} onClick={e=>{if(start.current&&e.target===e.currentTarget)dismiss()}}>
    <div className="dialog-stack">
      <div className="popup-header"><h2>{title}</h2><button className="icon close" aria-label="关闭" onClick={dismiss}><X size={21}/></button></div>
      <div className="popup-body">{children}</div>
      {footer&&<div className="popup-footer">{footer}</div>}
      <Notice inDialog/>
    </div></dialog>
}
export function Notice({inDialog=false}:{inDialog?:boolean}){
  const {notice,modal,undo}=useApp()
  if(!notice||!!modal!==inDialog)return null
  return <div className="notice" key={notice.id} role="status"><span>{notice.text}</span>{notice.undo&&<button onClick={()=>undo()}>撤销</button>}</div>
}
export function ColorDot({color}:{color:Card['color']}){
  return <i className={'dot '+(color==='全'?'multi':'')} title={color+'色'} style={{backgroundColor:HUES[color]}}/>
}
export function selectedVersion(c:Card,deck:Deck){return artOf(c,deck.art[c.id])}
export function cssVar(key:string,value:string|number){return {['--'+key]:value} as CSSProperties}
export function Picture({c,v,small=false,eager=false}:{c:Card;v?:Print;small?:boolean;eager?:boolean}){
  const {deck}=useApp()
  const print=v||selectedVersion(c,deck)
  return <Art key={print.code} c={c} p={print} small={small} eager={eager}/>
}
const graphics:Record<string,number>={'突进':0,'压制':1,'守备':2,'补给':3,'连携':4,'侦察':5,'充能':6,'支援':7,'强化':8,'部署':9,'驻留':10}
function emblem(card:Card){
  if(card.kind==='AP')return 11
  const skill=mappedSkill(card)
  const k=graphics[skill]??11
  if(card.effect&&/不会退场|保护|护盾|驻守/.test(card.effect)&&!card.keywords.includes('冲击 1'))return 2
  if(card.effect&&/查看牌库|检索|搜索/.test(card.effect))return 5
  if(card.effect&&/从手牌.{0,30}登场/.test(card.effect))return 11
  if(card.effect&&/抽.{0,4}张/.test(card.effect)&&card.trigger!=='DRAW')return 9
  if(card.effect&&/移除区|场外.*取/.test(card.effect))return 4
  if(card.keywords.includes('移动'))return 5
  if(card.color==='红'&&skill==='突进')return card.bp>=4000?8:1
  if(skill==='突进'&&card.color==='黄')return 3
  if(skill==='部署'&&card.cost===0)return card.gen>1?6:5
  if(skill==='补给'&&card.trigger==='DRAW')return 7
  if(skill==='连携'&&card.color==='蓝')return 11
  if(skill==='压制'&&card.color==='蓝')return 8
  return k
}
function Art({c,p,small,eager}:{c:Card;p:Print;small:boolean;eager:boolean}){
  const [tried,advance]=useState(0)
  const [ready,loaded]=useState(false)
  const root=useRef<HTMLSpanElement>(null)
  const [visible,mark]=useState(eager||!('IntersectionObserver' in window))
  useEffect(()=>{
    const item=root.current
    if(!item||visible)return
    const io=new IntersectionObserver(changes=>{
      if(changes.some(a=>a.isIntersecting)){mark(true);io.disconnect()}
    },{rootMargin:'150px 0px'})
    io.observe(item);return ()=>io.disconnect()
  },[visible])
  const urls=[
    imageLink(p),...(hosted?['/card/'+(p.tc?'tc':'jp')+'/'+fileName(p)]:[]),...(p.tc?[imageLink(p,'jp')]:[]),

  ]
  const g=emblem(c)
  const fail=!!document.documentElement.dataset.start||!!(c.sourceId&&!c.official)||tried>=urls.length
  return <span className={'picture '+(ready?'ready ':'')+(fail?'no-art ':'')+(small?'tiny-art':'')} ref={root} style={cssVar('ink',HUES[c.color])}>
    {!ready&&<span className="tile-info emblem-info" title="功能示意插图" aria-hidden="true">
      <i className="emblem" style={{backgroundPosition:(g%4)*100/3+'% '+Math.floor(g/4)*50+'%'}}/>
      <span className="fallback-rank">{c.kind==='AP'?'AP':c.cost}</span>
      <span className="emblem-note">示意</span>
      <b>{c.keywords.slice(0,2).join(' · ')||c.traits[0]||c.kind}</b>
      {!small&&<span className="fallback-bp">{c.kind} · {c.bp?c.bp+' BP':c.ap+' AP'}</span>}
    </span>}
    {visible&&!fail&&<img key={tried} src={urls[tried]} alt={c.name+' '+p.code} referrerPolicy="no-referrer" draggable={false} decoding="async" onLoad={()=>loaded(true)} onError={()=>advance(t=>t+1)}/>}
  </span>
}
export function Qty({c,v,large=false}:{c:Card;v?:Print;large?:boolean}){
  const {deck,stats,add}=useApp()
  const n=deck.cards[c.id]||0
  const reason=blockReason(deck,stats,c)
  const label=c.name+' '+displayId(c)
  return <span className={'qty '+(large?'big':'')}>
    <button aria-label={'减少 '+label} disabled={!n} title="移除一张" onClick={()=>add(c,-1)}><Minus size={large?18:14}/></button>
    <b>{n}</b>
    <button aria-label={'增加 '+label} aria-disabled={!!reason} title={reason||'加入一张'} onClick={()=>add(c,1,v)}><Plus size={large?18:14}/></button>
  </span>
}
export function Tile({c,list=false,eager=false,library=false}:{c:Card;list?:boolean;eager?:boolean;library?:boolean}){
  const {deck,stats,detail,fav,store,add,choose,filter}=useApp()
  const favorite=store.favorites.includes(c.id)
  const qtd=deck.cards[c.id]||0
  const capped=blockReason(deck,stats,c)
  const incompatible=deck.series!==c.series&&c.kind!=='AP'
  let p=selectedVersion(c,deck)
  if(filter.pack&&!library&&!qtd)p=c.prints.find(x=>x.code.startsWith(filter.pack+'/'))||p
  const text=c.name+' '+displayId(c)
  const title='查看 '+text
  const open=()=>detail(c)
  return <article className={['card-tile',list?'as-row':'',qtd?'chosen':'',favorite?'faved':''].join(' ')} style={cssVar('ink',HUES[c.color])} data-id={c.id}>
    <div className="tile-cover">
      <button className="pic-action" aria-label={title} onClick={open}><Picture c={c} v={p} eager={eager} small={list}/>
        {qtd>0&&!list&&<span className="owned-count">×{qtd}</span>}
      </button>
      <button className="fav-btn" aria-label={(favorite?'取消收藏 ':'收藏 ')+text} onClick={()=>fav(c)} aria-pressed={favorite}><Heart size={16} fill={favorite?'currentColor':'none'}/></button>
    </div>
    <div className="tile-info-row">
      <button onClick={open} className="tile-text" title={c.name}>
        <span className="tile-name"><ColorDot color={c.color}/><b>{c.name}</b></span>
        <span className="tile-code"><code>{displayId(c)}</code>{p.rarity!=='EDIT'&&<i className={'rarity rarity-'+p.rarity}>{p.rarity}</i>}</span>
      </button>
      {list&&<div className="row-extra"><span>{c.kind==='AP'?'行动点':c.kind}</span>{c.kind!=='AP'&&<><span>{c.cost} 能量</span><span>{c.ap} AP</span><span>{c.bp?c.bp+' BP':'—'}</span><span>{c.trigger||'—'}</span></>}</div>}
      {list&&<button className="icon plain row-fav" onClick={()=>fav(c)} aria-label={favorite?'取消收藏':'加入收藏'}><Heart size={18} fill={favorite?'currentColor':'none'}/></button>}
      {list&&!incompatible?<Qty c={c} v={p}/>:<button className={'add-one '+(qtd?'with-count':'')} title={incompatible?'切换到此作品':capped||'加入一张'} aria-disabled={!!capped&&!incompatible} aria-label={(incompatible?'切换作品 ':'加入 ')+text} onClick={()=>incompatible?choose(db.titles.get(c.series)!):add(c,1,p)}>
        {incompatible?<Layers size={16}/>:qtd>=limitOf(c,deck.format)?<Check size={18}/>:<Plus size={19} strokeWidth={2.1}/>}
      </button>}
    </div>
  </article>
}
export function SelectBox({value,options,change,label,className='',icon}:{value:string;options:(string|[string,string])[];change:(val:string)=>void;label:string;className?:string;icon?:ReactNode}){
  return <label className={'select '+className}>{icon}
    <select aria-label={label} value={value} onChange={e=>change(e.target.value)}>{options.map(v=>Array.isArray(v)?<option key={v[0]} value={v[0]}>{v[1]}</option>:<option key={v} value={v}>{v}</option>)}</select><ChevronDown size={15}/>
  </label>
}
export function toggle<T>(v:T[],x:T){return v.includes(x)?v.filter(p=>p!==x):[...v,x]}
export function SearchField({value,onInput,placeholder,auto=false}:{value:string;onInput:(v:string)=>void;placeholder:string;auto?:boolean}){
  return <label className="search"><Search size={19}/><input data-focus={auto?'':undefined} value={value} placeholder={placeholder} aria-label={placeholder} onChange={e=>onInput(e.target.value)}/>{value&&<button className="icon" aria-label="清除" onClick={()=>onInput('')}><X size={16}/></button>}</label>
}
