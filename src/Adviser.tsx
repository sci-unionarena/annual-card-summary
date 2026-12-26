import {useState,useEffect,useRef,useSyncExternalStore} from 'react'
import {Bot,Copy,Send,ChevronDown} from 'lucide-react'
import {db,useApp} from './state.tsx'
import {displayId,limitOf,type Card,type Deck} from './cards.ts'
import {exactDraw,printChance,type Groups} from './exact.ts'
import {askContext,consult,modelUrl} from './adviser.ts'
const prompts=['这套牌最容易卡在哪里？','哪些卡该减一张，换什么？','怎样提高起手稳定性？']
// Connection details live only in this page. No storage or backup of secrets.
let connection={endpoint:'',model:'',secret:''}

const listeners=new Set<()=>void>()
const subscribe=(fn:()=>void)=>{ listeners.add(fn);return ()=>{listeners.delete(fn)} }
export function Adviser({deck,base,groups,forceOpen=0,focus}:{deck:Deck;base:Deck;groups:Groups;forceOpen?:number;focus?:Card}){
  const {alert}=useApp()
  const [open,toggle]=useState(false)
  const settings=useSyncExternalStore(subscribe,()=>connection)

  const [question,ask]=useState(prompts[0])
  const cardPrompt=()=>{
    if(!focus)return
    const cap=limitOf(focus,deck.format)
    const nums=Array.from({length:Math.min(cap,12)},(_,i)=>i+1)
    const odds=nums.map(n=>n+' 张 '+[
      exactDraw(50,n,0,groups.draw),exactDraw(50,n,0,groups.draw,2),exactDraw(50,n,0,groups.draw,1,0,true)
    ].map(printChance).join(' / ')).join('，')
    ask(('请以最新清单为准。请评价 '+focus.name+'（'+displayId(focus)+'）应放几张，说明替换对象和理由。当前 '+(deck.cards[focus.id]||0)+' 张，单卡上限 '+cap+' 张。'+(odds?'按主卡 50 张抽 '+groups.draw+' 张，各列依次为直接抽到至少一张、至少两张、首次没中搁置重抽后至少一张的概率，'+odds+'。':'')).slice(0,1200))
  }
  useEffect(()=>{
    if(!forceOpen)return
    toggle(true)
    if(forceOpen<0)cardPrompt()
  },[forceOpen])
  const [include,allow]=useState(false)
  const [preview,show]=useState(false)
  const [request,pending]=useState(false)
  const [error,fail]=useState('')
  const [latest,respond]=useState<{prompt:string;question:string;answer:string}|null>(null)
  const abort=useRef<AbortController|null>(null),area=useRef<HTMLTextAreaElement>(null)
  const prompt=open?askContext(db,deck,base,groups,question,include):''
  useEffect(()=>()=>abort.current?.abort(),[])
  const update=(change:Partial<typeof settings>)=>{
    connection={...connection,...change}
    listeners.forEach(fn=>fn());fail('')
  }
  const copy=async()=>{
    show(true)
    try{
      if(!navigator.clipboard?.writeText)throw Error()
      await navigator.clipboard.writeText(prompt);alert('已复制牌表、计算和问题，可粘贴到当前对话')
    }catch{
      requestAnimationFrame(()=>{area.current?.focus();area.current?.select()})
      alert('已展开并选中内容，请复制到对话')
    }
  }
  async function send(){
    if(request)return
    const controller=new AbortController()
    abort.current=controller
    const timeout=setTimeout(()=>controller.abort(),90000)
    fail('');pending(true)
    try{
      const answer=await consult(settings.endpoint,settings.model,settings.secret,prompt,controller.signal)
      respond({prompt,question,answer})
    }catch(e){
      fail(controller.signal.aborted?'请求已取消或超时。':e instanceof TypeError?'连接失败。请确认服务已启动并允许来自本页面的浏览器请求，或使用复制方式。':(e as Error).message)
    }finally{clearTimeout(timeout);pending(false);abort.current=null}
  }
  let target=''
  try{target=new URL(modelUrl(settings.endpoint)).host}catch{}
  return <div className="tune-bot">
    <button className="tune-bot-toggle" type="button" aria-expanded={open} onClick={()=>toggle(!open)}><Bot size={18}/>询问大模型<span>{request?'等待回答':latest?'查看回答':'附当前牌表和概率'}</span><ChevronDown size={15}/></button>
    {open&&<div className="tune-consult">
      <div className="tune-prompts">{focus&&<button onClick={cardPrompt}>{displayId(focus)} 放几张？</button>}{prompts.map(q=><button key={q} onClick={()=>ask(q)}>{q}</button>)}</div>
      <textarea aria-label="组牌问题" maxLength={1200} rows={2} value={question} onChange={e=>ask(e.target.value)}/>
      <label className="tune-check"><input type="checkbox" checked={include} onChange={e=>allow(e.target.checked)}/>附上已选卡的效果和触发原文</label>
      <div className="tune-flex"><button className="btn subtle" disabled={!question.trim()} onClick={copy}><Copy size={15}/>复制到对话</button>
        <button className="link" onClick={()=>show(!preview)}>{preview?'收起内容':'查看发送内容'}</button></div>
      {preview&&<textarea readOnly rows={6} aria-label="发送内容" value={prompt} ref={area}/>}
      <details><summary>在本页直接问答 · 配置模型服务</summary>
        <p>可使用兼容 Chat Completions 的接口。仅在点击发送后把预览内容交给指定服务，可能产生费用。密钥只在当前页面内存中保留，请使用可信服务。</p>
        <label>接口地址<input autoComplete="off" value={settings.endpoint} placeholder="https://…/v1" onChange={e=>update({endpoint:e.target.value})}/></label>
        <label>模型名称<input autoComplete="off" value={settings.model} onChange={e=>update({model:e.target.value})}/></label>
        <label>密钥（可选）<input type="password" autoComplete="off" value={settings.secret} onChange={e=>update({secret:e.target.value})}/></label>
        <button className="link" onClick={()=>update({secret:'',endpoint:'',model:''})}>清除连接信息</button>
      </details>
      {(settings.endpoint||request)&&<div className="tune-flex">{request?<button className="btn subtle" onClick={()=>abort.current?.abort()}>取消请求</button>:
        <button className="btn primary" disabled={!settings.model.trim()||!question.trim()} onClick={send}><Send size={14}/>发送给 {target||'所选服务'}</button>}</div>}
      {error&&<p role="alert">{error}</p>}
      {latest&&<div className="tune-response"><strong>{latest.question}</strong>
        {latest.prompt!==prompt&&<p role="status">问题、牌表或计算条件已变化，以下回答对应先前版本。</p>}
        <div>{latest.answer}</div></div>}
    </div>}
  </div>
}
