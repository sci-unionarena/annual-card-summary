import {createRoot} from 'react-dom/client'
import {useState,useEffect,Component,type ReactNode} from 'react'
import './style.css'
import {db,useStudio,Workspace} from './state.tsx'
import {restorePools} from './vault.ts'
import {Header,ModalBox,Notice} from './ui.tsx'
import {Builder,Favorites,DeckPanel} from './Builder.tsx'
import {Lab,ImportDialog} from './Lab.tsx'
import {Arena} from './Arena.tsx'
import {Dialogs,Shelf} from './Dialogs.tsx'
import {Models} from './Effects.tsx'

function App({error}:{error:string}){
  const state=useStudio(!!error)
  const {page,modal,deck,storageError,poolError}=state
  const [seen,setSeen]=useState(false)
  const [keepLab,keep]=useState(false)
  useEffect(()=>{if(page==='lab')keep(true)},[page])
  useEffect(()=>{if(page==='arena')setSeen(true)},[page])
  useEffect(()=>{
    document.title='携战之境 · '+({builder:'组牌工坊',shelf:'我的卡组',arena:'对局室',favorites:'我的收藏',lab:'智能组牌'})[page]
  },[page])
  return <Workspace.Provider value={state}>
    <Header/>
    {(error||storageError||poolError)&&<div role="alert" className="storage-warning">{error||storageError||poolError}</div>}
    {page==='builder'?<Builder/>:(page==='favorites'||page==='shelf')&&<main className="frame subpage">{page==='favorites'?<Favorites/>:<Shelf/>}</main>}
    {(keepLab||page==='lab')&&<main className="frame subpage" hidden={page!=='lab'}><Lab/></main>}
    {(seen||page==='arena')&&<main className="frame subpage" hidden={page!=='arena'}><Arena/></main>}
    {modal==='deck'?<ModalBox className="dock-modal" title="当前卡组"><DeckPanel mobile/></ModalBox>:modal==='models'?<Models/>:modal==='import'?<ImportDialog/>:modal?<Dialogs key={modal}/>:null}
    <Notice/>
  </Workspace.Provider>
}
class Recovery extends Component<{children:ReactNode},{error:string}>{
  state={error:''}
  static getDerivedStateFromError(e:unknown){return {error:e instanceof Error?e.message:'页面异常'}}
  render(){
    return this.state.error?<div className="empty"><h2>页面遇到问题</h2><p>{this.state.error}</p><button className="btn primary" onClick={()=>location.reload()}>重新加载</button></div>:this.props.children
  }
}
async function run(){
  let error=''
  try{await restorePools(db)}catch{error='无法读取本地卡池，请检查浏览器的存储权限。'}
  createRoot(document.getElementById('root')!).render(<Recovery><App error={error}/></Recovery>)
}
void run()
