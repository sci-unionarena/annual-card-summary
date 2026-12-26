import {createContext,useContext,useEffect,useMemo,useRef,useState} from 'react'
import raw from '../public/data/cards.json'
import titles from '../public/data/works.json'
import {type Card,type Deck,type Print,type Work,type Color,type Kind,type SavedDeck,type Trigger,
 makeCatalog,initialDeck,emptyDeck,tally,change,validate,blockReason,clean,rarityRank} from './cards.ts'
import {parseList,readDeck,title} from './io.ts'
import {dropPool} from './vault.ts'
import {gunzipSync,strFromU8} from 'fflate'
import {installEvidence} from './evidence.ts'
export const db=makeCatalog(raw,titles)
const localText=typeof document==='undefined'?null:document.getElementById('localText')
if(localText?.textContent){
  const raw=atob(localText.textContent)
  const bytes=new Uint8Array(raw.length)
  for(let i=0;i<bytes.length;i++)bytes[i]=raw.charCodeAt(i)
  installEvidence(db,JSON.parse(strFromU8(gunzipSync(bytes))))
  localText.remove()
}
export type Filter={
  text:string; colors:Color[]; kind:Kind|''; energy:number[]; ap:number[]; triggers:Trigger[]
  rarities:string[]; pack:string; trait:string; skill:string; bp:number; favorite:boolean; added:boolean
}
export const fresh:Filter={text:'',colors:[],kind:'',energy:[],ap:[],triggers:[],rarities:[],pack:'',trait:'',skill:'',bp:0,favorite:false,added:false}
export function extraCount(f:Filter){
  return f.energy.length+f.ap.length+f.triggers.length+f.rarities.length+ +!!f.pack+ +!!f.trait+ +!!f.skill+ +!!f.bp+ +f.favorite+ +f.added
}
export const sorting=['推荐排序','卡号顺序','能量从低到高','能量从高到低','BP 从高到低','稀有度优先','已加入优先']
export function filtered(work:Work,f:Filter,favs:string[],deck:Deck,sort:number){
  const pool=f.kind==='AP'?work.apCards:sort===0?work.fast:work.cards
  const text=f.text.trim().replace(/^UC\d\d[A-Z]{2}\//i,'').split(/\s+/g).map(clean).filter(Boolean)
  const output=pool.filter(c=>{
    if(f.kind && f.kind!==c.kind)return false
    if(text.length&&!text.every(t=>c.match.includes(t)))return false
    if(f.favorite&&!favs.includes(c.id))return false
    if(f.added&&!deck.cards[c.id])return false
    if(f.pack&&!c.prints.some(v=>v.code.startsWith(f.pack+'/')))return false
    if(f.kind==='AP')return true
    if(f.colors.length&&c.color!=='全'&&!f.colors.includes(c.color as Color))return false
    if(f.energy.length&&!f.energy.includes(Math.min(7,c.cost)))return false
    if(f.ap.length&&!f.ap.includes(c.ap))return false
    if(f.bp&&c.bp<f.bp)return false
    if(f.triggers.length&&!f.triggers.includes(c.trigger))return false
    if(f.rarities.length&&!c.prints.some(v=>f.rarities.includes(v.rarity)))return false
    if(f.trait&&!c.traits.includes(f.trait))return false
    if(f.skill&&!c.keywords.includes(f.skill))return false
    return true
  })
  const order=(c:Card)=>[0,0,c.cost,-c.cost,-c.bp,rarityRank(c),-(deck.cards[c.id]||0)][sort]
  if(sort>1)output.sort((a,b)=>order(a)-order(b)||a.id.localeCompare(b.id))
  return output
}
export type Modal='models'|'choose'|'new'|'save'|'rename'|'rules'|'import'|'export'|'filters'|'auto'|'draw'|'clear'|'remove'|'menu'|'deck'|'settings'|'detail'|'navigation'|'copy'|'list'|'help'
type Page='builder'|'shelf'|'favorites'|'arena'|'lab'
type Store={drafts:Record<string,Deck>;active:string;saved:SavedDeck[];favorites:string[];layout:'grid'|'list'}
export const KEY='ua.deckstudio.v1'
const initStore=():Store=>({active:'ARK',drafts:{ARK:initialDeck(db)},saved:[],favorites:[],layout:'grid'})
const firstMessage={error:''}
function restore():Store{
  let obj:Partial<Store>={}
  try{
    const file=localStorage.getItem(KEY)
    if(!file)return initStore()
    obj=JSON.parse(file) as Store
    if(!obj || !obj.active || !obj.drafts||!Array.isArray(obj.saved))throw new Error()
  }catch{
    firstMessage.error='无法读取浏览器存储，请及时导出牌表'
    return initStore()
  }
  function valid(d:unknown){
    const parsed=readDeck(db,d)
    if(!parsed.deck||!d||typeof d!=='object')return null
    const raw=d as Deck
    return {...parsed.deck,savedId:typeof raw.savedId==='string'?raw.savedId:undefined,sample:raw.sample===true}
  }
  const saved:SavedDeck[]=[]
  for(const raw of obj.saved){
    const deck=valid(raw)
    if(deck&&deck.savedId)saved.push({...deck,savedId:deck.savedId,date:Number(raw.date)||0})
  }
  const drafts:Store['drafts']={}
  for(const [key,raw] of Object.entries(obj.drafts)){
    const deck=valid(raw)
    if(deck&&deck.series===key)drafts[key]=deck
  }
  const active=db.titles.has(obj.active)?obj.active:'ARK'
  drafts[active]??=emptyDeck(db.titles.get(active)!)
  return {active,drafts,saved,favorites:Array.isArray(obj.favorites)?[...new Set(obj.favorites.filter(id=>db.byId.has(id)))]:[],layout:obj.layout==='list'?'list':'grid'}
}
export const makeID=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8)
export function useStudio(unavailable=false){
  const [store,setStore]=useState(restore)
  const [storageError,warnStorage]=useState(firstMessage.error)
  const [page,pageTo]=useState<Page>(()=>document.documentElement.dataset.start==='arena'?'arena':document.documentElement.dataset.start==='lab'?'lab':'builder')
  const [arenaRequest,requestMatch]=useState<{deck:Deck;id:string;mode:'auto'|'play';opponent?:Deck;compare?:boolean}|null>(null)
  const [labId,labFocus]=useState('')
  const [modelWork,focusModel]=useState<Work|null>(null)
  const goModels=(w:Work)=>{focusModel(w);open('models')}
  const [poolError,setPoolError]=useState('')
  const [modal,show]=useState<Modal|null>(null)
  const [filter,refine]=useState<Filter>(fresh)
  const [sort,setSort]=useState(0)
  const [selected,select]=useState<Card|null>(null)
  const [removeId,remove]=useState('')
  const [incoming,importText]=useState('')
  const [notice,setNotice]=useState<{text:string;id:number;undo?:boolean}|null>(null)
  const [tab,setTab]=useState<'cards'|'stats'>('cards')
  const [theory,setTheory]=useState(false)
  const [mode,setMode]=useState<'all'|'AP'>('all')
  const [more,setMore]=useState(30)
  const search=useRef<HTMLInputElement>(null)
  const history=useRef<{prev:Deck[];next:Deck[]}>({prev:[],next:[]})
  const from=useRef<{modal:Modal|null}>({modal:null})
  const deck=store.drafts[store.active], work=db.titles.get(store.active)!
  const stats=useMemo(()=>tally(db,deck),[deck])
  const saved=store.saved.find(s=>s.savedId===deck.savedId)
  const dirty=!saved || !sameDeck(saved,deck)
  const results=useMemo(()=>filtered(work,filter,store.favorites,deck,sort),[work,filter,store.favorites,deck,sort])
  const alert=(text:string,undo=false)=>setNotice({text,id:Date.now(),undo})
  const open=(key:Modal|null)=>{show(key);setNotice(null)}
  const close=()=>{show(modal==='detail'?from.current.modal:null);setNotice(null)}
  const resetFilters=()=>{refine(fresh);setMore(30);setSort(0)}
  const navigate=(p:Page)=>{pageTo(p);show(null);window.scrollTo(0,0)}
  const launch=(d:Deck,mode:'auto'|'play'='play',opponent?:Deck,compare=false)=>{
    requestMatch({deck:d,mode,id:makeID(),opponent,compare})
    navigate('arena')
  }
  const goLab=(w:Work)=>{navigate('lab');labFocus(w.id)}
  const keepPlan=(d:Deck)=>{
    if(store.saved.some(s=>sameDeck(s,d))){alert('「我的卡组」已有相同的构筑');return}
    const item:SavedDeck={...d,savedId:makeID(),date:Date.now()}
    setStore(s=>({...s,saved:[item,...s.saved]}))
    alert('已保存「'+d.name+'」')
  }
  const forgetWork=async(w:Work)=>{
    if(!w.custom||store.saved.some(s=>s.series===w.id||Object.keys(s.cards).some(k=>k.startsWith(w.id+'~')))){
      alert('有已保存的卡组使用此卡池，请先处理相关存档');return
    }
    if(store.active===w.id||Object.values(store.drafts).some(d=>Object.keys(d.cards).some(k=>k.startsWith(w.id+'~')))){
      alert('当前草稿在使用此卡池。请先清空关联草稿并切换作品。');return
    }
    await dropPool(db,w.id)
    history.current={prev:[],next:[]}
    setStore(o=>{const drafts={...o.drafts};delete drafts[w.id];return {...o,drafts,favorites:o.favorites.filter(id=>db.byId.has(id))}})
    requestMatch(null)
    labFocus('')
    alert('已移除导入的作品')
  }
  const activate=(next:Deck,switchPage:boolean=true)=>{
    history.current={prev:[],next:[]}
    labFocus(next.series)
    setStore(old=>({...old,active:next.series,drafts:{...old.drafts,[next.series]:next}}))
    resetFilters();setMode('all');setTab('cards');setTheory(false)
    if(switchPage)navigate('builder')
  }
  const choose=(w:Work)=>{
    if(w.id!==work.id)activate(store.drafts[w.id]||emptyDeck(w,'未命名卡组',deck.format))
    else {navigate('builder');resetFilters()}
    if(!w.available)alert(w.custom?'可用数量不足 50 张，可以查卡和保存草稿。':'此作品目前只有宣传卡，可查阅并保存草稿')
  }
  const commit=(next:Deck,log=true)=>{
    const errors=validate(db,next)
    if(errors.length){alert(errors[0]);return false}
    if(log){
      const hist=history.current
      hist.prev=[...hist.prev.slice(-79),deck];hist.next=[]
    }
    setStore(o=>({...o,drafts:{...o.drafts,[next.series]:next}}))
    return true
  }
  const undo=(redo=false)=>{
    const h=history.current
    const original=(redo?h.next:h.prev).pop()
    if(!original)return
    const list=redo?h.prev:h.next;list.push(deck)
    commit(original,false);setNotice(null)
    setMode('all')
  }
  const load=(next:Deck,msg='已载入卡组')=>{
    const previous=store.drafts[next.series]
    let backup=false
    if(previous&&!previous.sample&&Object.keys(previous.cards).length && !sameDeck(previous,next) && !store.saved.some(s=>sameDeck(s,previous))){
      const snapshot={...previous,name:title(previous.name+' · 草稿'),savedId:makeID(),date:Date.now()}
      setStore(s=>({...s,saved:[snapshot,...s.saved]}));backup=true
    }
    activate(next)
    alert(backup?msg+'，原草稿已存入「我的卡组」':msg)
  }
  const add=(c:Card,n:number,p?:Print)=>{
    if(n>0){
      const reason=blockReason(deck,stats,c)
      if(reason){alert(reason);return}
    }
    if(n<0&&!deck.cards[c.id])return
    if(commit(change(deck,c,n,p))){
      setMode(c.kind==='AP'?'AP':'all')
      if(n>0&&c.kind!=='AP'&&stats.total+n===50)alert('主卡组已满 50 张，构筑检查通过')
      else setNotice(null)
    }
  }
  const save=(nextName:string,copy=false)=>{
    const savedId=(!copy && deck.savedId)||makeID()
    const newDeck:Deck={...deck,savedId,name:title(nextName),sample:false}
    const item:SavedDeck={...newDeck,savedId,date:Date.now()}
    setStore(o=>({...o,saved:[item,...o.saved.filter(s=>s.savedId!==savedId)],drafts:{...o.drafts,[newDeck.series]:newDeck}}))
    history.current={prev:[],next:[]}
    show(null);alert(storageError?'已保留在此页面，请及时导出':'卡组已保存到「我的卡组」')
  }
  const confirmRemove=()=>{
    const drafts={...store.drafts}
    for(const [key,d] of Object.entries(drafts))if(d.savedId===removeId)drafts[key]={...d,savedId:undefined}
    history.current={prev:[],next:[]}
    setStore(o=>({...o,saved:o.saved.filter(d=>d.savedId!==removeId),drafts}))
    show(null);alert('已删除存档，当前草稿仍然保留')
  }
  const duplicate=(d:SavedDeck)=>{
    setStore(s=>({...s,saved:[{...d,savedId:makeID(),date:Date.now(),name:title(d.name+' · 副本')},...s.saved]}))
    alert('已创建副本')
  }
  const fav=(c:Card)=>{
    const is=store.favorites.includes(c.id)
    setStore(o=>({...o,favorites:is?o.favorites.filter(id=>id!==c.id):[c.id,...o.favorites]}))
    alert(is?'已取消收藏':'已加入「我的收藏」')
  }
  const detail=(card:Card)=>{
    if(modal!=='detail')from.current.modal=modal
    select(card);open('detail')
  }
  const layout=(layout:Store['layout'])=>setStore(o=>({...o,layout}))
  const importOpen=(code='')=>{importText(code);open('import')}
  const exportOpen=()=>open('export')
  useEffect(()=>{
    if(firstMessage.error||unavailable)return
    try{localStorage.setItem(KEY,JSON.stringify(store));warnStorage('')}
    catch{warnStorage('浏览器存储不可用，请及时导出卡组')}
  },[store])
  useEffect(()=>{
    function check(){
      if(location.hash.startsWith('#deck=')){
        const share=location.hash.slice(6)
        importOpen(share)
        if(!parseList(db,share).deck)alert('分享码无效')
        try{historyReplace()}catch{}
      }
    }
    check()
    window.addEventListener('hashchange',check)
    return ()=>window.removeEventListener('hashchange',check)
  },[])
  useEffect(()=>{
    if(!notice)return
    const timer=setTimeout(()=>setNotice(null),notice.undo?4200:2700)
    return ()=>clearTimeout(timer)
  },[notice])
  useEffect(()=>{setMore(30)},[filter,sort])
  useEffect(()=>{
    const handler=(e:KeyboardEvent)=>{
      if(modal || page!=='builder'||e.target instanceof HTMLInputElement||e.target instanceof HTMLTextAreaElement||e.target instanceof HTMLSelectElement)return
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();undo(e.shiftKey)}
      else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();open('save')}
      else if(e.key==='/'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();search.current?.focus()}
    }
    document.addEventListener('keydown',handler)
    return ()=>document.removeEventListener('keydown',handler)
  })
  return {store,deck,work,stats,dirty,saved,page,navigate,modal,open,close,tab,setTab,mode,setMode,theory,setTheory,selected,detail,select,add,undo,
    canUndo:!!history.current.prev.length,canRedo:!!history.current.next.length,commit,load,choose,save,duplicate,removeId,remove,confirmRemove,fav,layout,
    filter,refine,sort,setSort,more,setMore,search,results,resetFilters,notice,alert,storageError,incoming,importText,importOpen,exportOpen,
    keepPlan,goModels,modelWork,launch,arenaRequest,requestMatch,goLab,labId,labFocus,poolError,setPoolError,forgetWork}
}
function historyReplace(){window.history.replaceState(null,'',location.pathname+location.search)}
function sameDeck(a:Deck,b:Deck){
  return a.name===b.name&&a.series===b.series&&a.format===b.format&&JSON.stringify(a.cards)===JSON.stringify(b.cards)&&JSON.stringify(a.art)===JSON.stringify(b.art)
}
type Studio = ReturnType<typeof useStudio>
export const Workspace=createContext<Studio|null>(null)
export const useApp=()=>useContext(Workspace)!
