import {useEffect,useMemo,useRef,useState,type ReactNode,type CSSProperties} from 'react'
import {
  Activity,ArrowLeft,ArrowRight,ArrowRightLeft,Bot,Check,ChevronDown,ChevronLeft,ChevronRight,
  ChevronsUp,CircleHelp,Clock3,CloudOff,Eye,FastForward,FileDown,Flag,GraduationCap,History,
  Layers3,Lightbulb,ListChecks,Orbit,Pause,Play,RotateCcw,Shield,SkipBack,SkipForward,Sparkles,
  Square,StepForward,Swords,Target,Trash2,Trophy,UserRound,X,Zap,
} from 'lucide-react'
import {db,makeID,useApp} from './state.tsx'
import {HUES,displayId,tally,validate,type Deck} from './cards.ts'
import {fill,selectColor} from './analysis.ts'
import {plansFor} from './engines.ts'
import {download} from './io.ts'
import {editRows,listRows} from './vault.ts'
import {
  PASS,ROUNDS,RULE,SITES,STYLES,apply,awardAt,describe,instructions,lanes,legal,other,place,practiceSignal,
  reconstruct,resultOf,sameAction,scores,seats,toForce,type Action,type Board,type Force,type Frame,
  type Pair,type RecordGame,type Setup,type Side,type Step,type Style,type Token,
} from './battle.ts'
import {decide,autoDecision,decisionTrace,lesson,type Lesson,type Advice} from './coach.ts'
import {League} from './League.tsx'
import {DecisionLab} from './DecisionLab.tsx'
import {pairedMatches} from './paired.ts'
import {ClosingDrill} from './ClosingDrill.tsx'
import {PairReport} from './PairReport.tsx'
import {UnitReport} from './UnitReport.tsx'
import {ArenaReport} from './ArenaReport.tsx'
import {rememberForce} from './arenaReport.ts'
import {effectName,effectText,executable} from './battleFx.ts'
import {compiledCount,EffectCount,EffectSteps,EffectTargets,StepEffects} from './BattleEffects.tsx'
import './arena.css'

type Mode=Setup['mode']
type View='lobby'|'game'|'records'|'lessons'|'league'
type Config={thinking:boolean;styles:Pair<Style>;mode:Mode;count:number;trained:boolean;guide:boolean;first:Side;seed:string}
type Option={deck:Deck;source:string;key:string}
type Challenge={deck:Deck;opponent?:Deck}
type Pending={id:string;game:RecordGame;guide:boolean}
type DeleteAsk={table:'lessons'|'matches';ids:string[];text:string}
type Progress={done:number;goal:number}
type Pop={name:'guide'}|{name:'units';force:Force}|{name:'remove';item:DeleteAsk}|{name:'overwrite';proceed:()=>void}
const stamp=(n:number)=>new Date(n).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
const contest=(s:Setup,t:Side)=>!t&&s.mode==='play'?'你':s.mode==='play'?'对手 AI':t?'AI B':'AI A'
const label=(m:Mode)=>m==='play'?'人机练习':'AI 自对弈'
const byName:Record<Step['by'],string>={ai:'AI',human:'手动',coach:'纠正',hint:'采纳建议'}
const flip=<T,>(pair:Pair<T>):Pair<T>=>[pair[1],pair[0]]
function replace<T>(pair:Pair<T>,i:Side,v:T):Pair<T>{return i?[pair[0],v]:[v,pair[1]]}
const deckKey=(d:Deck)=>d.series+'|'+d.name+'|'+Object.keys(d.cards).sort().map(id=>id+'='+d.cards[id]).join(',')
const seedValue=()=>Math.floor(Math.random()*4294967296)
function fixedSeed(input:string){
  const text=input.trim()
  if(!text)return undefined
  return /^\d+$/.test(text)&&Number(text)<=0xffffffff?Number(text):null
}
const pct=(n:number,total:number)=>total?(n*100/total).toFixed(1).replace(/\.0$/,'')+'%':'—'
const recent=<T extends {date:number}>(rows:T[])=>rows.sort((a,b)=>b.date-a.date)
const screenTop=()=>window.scrollTo({top:0,behavior:'instant'})
const unitHue=(token:Token)=>({'--unit':HUES[token.color]} as CSSProperties)
const desc=(g:RecordGame)=>g.setup.sides.map(f=>f.label).join(' 对 ')
const outcome=(g:RecordGame)=>{
  const who=resultOf(g.score)
  return who===-1?'平局':g.setup.mode==='play'?(who?'落败':'获胜'):contest(g.setup,who)+' 胜'
}
const sideName=(s:Setup,t:Side)=>s.mode==='play'&&t===0?'你':s.mode==='play'?'AI':t?'B':'A'
const isMe=(b:Board,s:Setup)=>s.mode==='play'&&!b.turn
const isLive=(g:RecordGame|null)=>!!g&&!reconstruct(g.setup,g.steps).at(-1)!.board.over
function matchStats(games:RecordGame[]){
  let a=0,b=0,first=0,afirst=0,afirstWins=0,ascore=0,bscore=0,taught=0
  const n=games.length
  for(const g of games){
    const winner=resultOf(g.score)
    if(winner===0)a++
    if(winner===1)b++
    if(winner===g.setup.first)first++
    if(g.setup.first===0){afirst++;if(winner===0)afirstWins++}
    ascore+=g.score[0];bscore+=g.score[1]
    taught+=g.steps.filter(step=>step.by==='coach').length
  }
  return {n,a,b,first,tied:n-a-b,afirst,afirstWins,ascore,bscore,taught}
}
function saveJSON(name:string,value:unknown){
  download(name+'.json',JSON.stringify(value,null,2),'application/json;charset=utf-8')
}
function saveCSV(games:RecordGame[]){
  function safe(v:unknown){
    const s=String(v)
    return '"'+(/^[\s]*[=+@\-\t\r]/.test(s)?"'":"")+s.replaceAll('"','""')+'"'
  }
  const items=[['时间','模式','A 方','A 卡组','A 策略','B 方','B 卡组','B 策略','先手','A 得分','B 得分','结果','行动数','纠正动作','应用指导','随机种子','对局标识','批次','思考方式'],
    ...games.map(g=>{
      const {sides:[a,b],styles,first,seed,mode,batch,trained}=g.setup
      return [new Date(g.date).toISOString(),label(mode),a.series,a.label,styles[0],b.series,b.label,styles[1],first?'B':'A',...g.score,outcome(g),
        g.steps.length,g.steps.filter(v=>v.by==='coach').length,trained?'开启':'关闭',seed,g.id,batch||'',g.setup.thinking?'深思':'标准']
    })]
  download('棱镜战线-战绩.csv','\ufeff'+items.map(r=>r.map(safe).join(',')).join('\r\n'),'text/csv;charset=utf-8')
}

function available(deck:Deck,item:Challenge|null,saved:Deck[],pools:string[]){
  const all:Option[]=[],seen=new Set<string>()
  const register=(d:Deck|undefined,source:string)=>{
    if(!d||validate(db,d,true).length)return
    const key=deckKey(d)
    if(seen.has(key))return
    seen.add(key);all.push({deck:d,source,key})
  }
  register(item?.deck,'带入卡组')
  register(item?.opponent,'对手卡组')
  const size=tally(db,deck).total
  if(size===50)register(deck,'当前卡组')
  else if(size>0){
    const color=selectColor(db,deck)
    const built=fill(db,deck,color)??fill(db,deck,color,'均衡',{mixed:true})
    if(built)register(built.deck,'草稿补全')
  }
  const works=new Set([item?.deck.series,item?.opponent?.series,deck.series,...pools])
  for(const id of works){
    const work=id&&db.titles.get(id)
    if(work)for(const p of plansFor(db,work,deck.format))if(p.deck)register(p.deck,'自动组牌')
  }
  for(const d of saved)register(d,'已保存')
  if(!all.length)for(const p of plansFor(db,db.titles.get('ARK')!))if(p.deck)register(p.deck,'示例卡组')
  return all
}

export function Arena(){
  const {store,deck,page,modal,alert,arenaRequest,requestMatch}=useApp()
  const [view,setView]=useState<View>('lobby')
  const [config,setConfig]=useState<Config>({thinking:false,mode:'play',count:1,styles:['均衡','均衡'],trained:true,first:0,guide:false,seed:''})
  const [playingLeague,leagueRunning]=useState(false)
  const [returnTo,rememberPage]=useState<'league'|'records'>('records')
  const [poolIds,selectPools]=useState<string[]>([])
  const [challenge,setChallenge]=useState<Challenge|null>(arenaRequest)
  const [choose,setChoose]=useState<Pair<string>>(['',''])
  const [loaded,setLoaded]=useState(false)
  const [records,setRecords]=useState<RecordGame[]>([])
  const [lessons,setLessons]=useState<Lesson[]>([])
  const [game,setGame]=useState<RecordGame|null>(null)
  const [replay,setReplay]=useState<{game:RecordGame;at:number}|null>(null)
  const [pop,show]=useState<Pop|null>(null)
  const [guide,setGuide]=useState(false)
  const [autoplay,setAutoplay]=useState(false)
  const [filter,setFilter]=useState('')
  const [batch,setBatch]=useState<Progress|null>(null)
  const [offline,warn]=useState(false)
  const cancel=useRef(false)
  const scratchOwner=useRef('')
  const active=page==='arena'
  const visible=useRef(active)
  visible.current=active
  const live=useMemo(()=>isLive(game),[game])
  const opts=useMemo(()=>available(deck,challenge,store.saved,poolIds),[deck,challenge,store.saved,db.works.length,poolIds])
  const firstChoice=opts.find(o=>o.key===choose[0])??opts[0]
  const secondChoice=opts.find(o=>o.key===choose[1])??opts.find(o=>o.key!==firstChoice?.key)??firstChoice
  const choices:Pair<Option>=[firstChoice,secondChoice]
  function failure(){warn(true)}
  async function saveLeagueGames(games:RecordGame[]){
    setRecords(old=>[...games,...old])
    try{await editRows('matches',games)}catch{failure()}
  }
  function pickPool(side:Side,id:string){
    const pools=Array.from(new Set([...poolIds,id]))
    const item=available(deck,challenge,store.saved,pools).find(o=>o.deck.series===id)
    if(!item){alert('该作品目前没有足够的合法主卡。');return}
    selectPools(pools)
    setChoose(replace([firstChoice.key,secondChoice.key],side,item.key))
  }
  useEffect(()=>{
    let here=true
    void Promise.allSettled([listRows<RecordGame>('matches'),listRows<Lesson>('lessons'),listRows<Pending>('scratch')]).then(([m,l,p])=>{
      if(!here)return
      if(m.status==='fulfilled')setRecords(recent(m.value.filter(g=>g.setup?.v===RULE)))
      else failure()
      if(l.status==='fulfilled')setLessons(recent(l.value))
      else failure()
      if(p.status==='fulfilled'){
        const pending=p.value.find(r=>r.id==='arena')
        try{
          if(pending&&pending.game.setup.v===RULE&&isLive(pending.game)&&!(m.status==='fulfilled'&&m.value.some(row=>row.id===pending.game.id))){
            scratchOwner.current=pending.game.id
            setGame(pending.game);setGuide(pending.guide)
          }
        }catch{failure()}
      }else failure()
      setLoaded(true)
    })
    return ()=>{here=false}
  },[])
  useEffect(()=>{
    if(!active||!arenaRequest||batch||playingLeague)return
    setChallenge(arenaRequest);setView('lobby');setReplay(null)
    setConfig(c=>arenaRequest.compare?{...c,mode:'auto',count:50,first:0,styles:['均衡','均衡'],trained:false,guide:false}:{...c,mode:arenaRequest.mode,count:1})
    setChoose([deckKey(arenaRequest.deck),arenaRequest.opponent?deckKey(arenaRequest.opponent):''])
    requestMatch(null)
  },[arenaRequest,active,batch,playingLeague])
  function go(v:View){
    setView(v);setReplay(null);show(null);setAutoplay(false);screenTop()
    if(v==='records')setFilter('')
  }
  function resume(){go('game')}
  function watch(g:RecordGame,at=0){
    rememberPage(view==='league'?'league':'records')
    setAutoplay(false);setReplay({game:g,at});setView('game');screenTop()
  }
  function saveScratch(g:RecordGame,teaching:boolean){
    scratchOwner.current=g.id
    void editRows<Pending>('scratch',[{id:'arena',game:g,guide:teaching}]).catch(failure)
  }
  function changeGuide(v:boolean){
    setConfig(c=>({...c,guide:v}))
    setGuide(v);if(live&&game)saveScratch(game,v)
  }
  function learn(sample:Lesson){
    setLessons(items=>[sample,...items])
    void editRows('lessons',[sample]).catch(failure)
  }
  function progress(g:RecordGame,finished:boolean,sample?:Lesson){
    setGame(g)
    if(sample)learn(sample)
    if(finished){
      setRecords(items=>[g,...items.filter(x=>x.id!==g.id)])
      void editRows('matches',[g]).then(()=>{
        if(scratchOwner.current===g.id)return editRows('scratch',[],['arena'])
      }).catch(failure)
    }else saveScratch(g,guide)
  }
  function protect(fn:()=>void){
    if(live&&game!.steps.length>0)show({name:'overwrite',proceed:fn})
    else fn()
  }
  function start(s:Setup,teaching:boolean,steps:Step[]=[]){
    const current=reconstruct(s,steps).at(-1)!.board
    const g:RecordGame={setup:s,id:makeID(),steps,date:Date.now(),score:scores(current)}
    setGame(g);go('game');setGuide(teaching);setAutoplay(!teaching);saveScratch(g,teaching)
  }
  async function runMany(s:Setup,goal:number){
    if(batch)return
    cancel.current=false
    const id=makeID()
    let done=0
    setBatch({done,goal})
    try{
      await pairedMatches({...s,batch:id},goal,lessons,{
        id:makeID,stopped:()=>cancel.current,
        async publish(pair){
          done+=pair.length
          setRecords(old=>[...pair,...old])
          setBatch({done,goal})
          try{await editRows('matches',pair)}catch{failure()}
        }
      })
      if(done<goal)alert('已停止，保留 '+done+' 局完整对照')
    }catch{alert('批量测试已停止，可查看已完成的记录')}
    finally{
      setBatch(null)
      if(done){
        setView('records');setFilter(id)
        if(visible.current)screenTop()
      }
    }
  }
  function launch(){
    if(!loaded||batch||!choices.every(Boolean))return
    const seed=fixedSeed(config.seed)
    if(seed===null){alert('固定种子应为 0 至 4294967295 的整数，留空可随机生成。');return}
    if(choices.some(c=>validate(db,c.deck,true).length)){alert('卡池已变动，请重新选择有效卡组');return}
    const s:Setup={v:RULE,thinking:config.thinking,mode:config.mode,first:config.first,trained:config.trained,seed:seed??seedValue(),styles:config.styles,
      sides:[rememberForce(db,choices[0].deck),rememberForce(db,choices[1].deck)]}
    if(config.mode==='auto'&&config.count>1)void runMany(s,config.count)
    else protect(()=>start(s,config.guide))
  }
  async function remove(ask:DeleteAsk){
    show(null)
    const ids=new Set(ask.ids)
    try{
      await editRows(ask.table,[],ask.ids)
      if(ask.table==='lessons')setLessons(rows=>rows.filter(row=>!ids.has(row.id)))
      else {
        setRecords(rows=>rows.filter(row=>!ids.has(row.id)))
        if(!live&&game&&ids.has(game.id))setGame(null)
        if(filter&&!records.some(r=>r.setup.batch===filter&&!ids.has(r.id)))setFilter('')
      }
      alert('已删除选中的记录')
    }catch{failure();alert('存储不可用，删除未完成')}
  }
  const removeAsk=(item:DeleteAsk)=>show({name:'remove',item})
  const match=replay?.game??game
  const tabs=[['lobby','对局设置',Swords],['league','循环赛',Trophy],['records','对局记录',History],['lessons','指导记录',GraduationCap]] as const
  return <section className="prism">
    <div className="prism-head">
      {view==='game'?<button className="prism-text" onClick={()=>replay?setView(returnTo):go('lobby')}><ArrowLeft size={17}/>{replay?(returnTo==='league'?'返回循环赛':'返回记录'):live?'暂停并返回':'返回设置'}</button>:<h1>对局室</h1>}
      {view!=='game'&&<div className="prism-tabs">{tabs.map(([v,t,Icon])=><button key={v} disabled={!!batch||playingLeague||!loaded} onClick={()=>go(v)} aria-current={v===view?'page':undefined}><Icon size={16}/>{t}{(v==='records'||v==='lessons')&&<span>{v==='records'?records.length:lessons.length}</span>}</button>)}</div>}
      <button className="prism-text prism-guide" onClick={()=>show({name:'guide'})}><CircleHelp size={17}/>练习规则</button>
    </div>
    {offline&&<p className="prism-warning"><CloudOff size={17}/>本地记录读取或保存失败。请在关闭页面前导出需要保留的战绩。</p>}
    {view==='league'&&<League options={opts} lessons={lessons} records={records} watch={watch} onAdd={saveLeagueGames} busy={leagueRunning}/>}
    {view==='lobby'&&<>
      {live&&game&&!batch&&<div className="prism-resume"><Clock3 size={16}/><span>未结束 · {desc(game)} · 已走 {game.steps.length} 步</span><button onClick={resume}>继续对局 <ArrowRight size={15}/></button></div>}
      <Lobby {...{opts,pickPool,choices,config,setConfig,batch,launch,records,lessons,watch,loaded}}
        onRecords={()=>go('records')} onLearn={()=>go('lessons')}
        change={(i,key)=>setChoose(replace([firstChoice.key,secondChoice.key],i,key))}
        swap={()=>{setChoose([secondChoice.key,firstChoice.key]);setConfig({...config,styles:flip(config.styles)})}}
        openUnit={force=>show({name:'units',force})} stop={()=>cancel.current=true}/>
    </>}
    {view==='game'&&match&&<Table key={match.id+'_'+(replay?'replay':'live')} game={match} replay={!!replay} at={replay?.at??0}
      running={active&&!modal&&!pop} {...{lessons,guide,changeGuide,progress,autoplay,watch,learn}}
      retry={(s,keep)=>protect(()=>start({...s,batch:undefined,trained:config.trained,seed:keep?s.seed:seedValue()},config.guide))}
      correct={(s,steps)=>protect(()=>start({...s,batch:undefined,trained:true},true,steps))}
      archive={()=>go('records')}/>}
    {view==='records'&&<Archive {...{records,watch,filter,setFilter,removeAsk,loaded}} lobby={()=>go('lobby')}/>}
    {view==='lessons'&&<Lessons {...{lessons,removeAsk}} practice={()=>{setConfig({...config,mode:'play',guide:true,trained:true,count:1});go('lobby')}}/>}
    {pop&&active&&<Popup pop={pop} close={()=>show(null)} remove={remove}/>}
  </section>
}

function Switch({value,toggle,children,sub}:{value:boolean;toggle:(v:boolean)=>void;children:ReactNode;sub?:string}){
  return <button className="prism-switch" role="switch" aria-label={typeof children==='string'?children:undefined} aria-checked={value} onClick={()=>toggle(!value)}>
    <span>{children}{sub&&<small>{sub}</small>}</span><i aria-hidden="true"/>
  </button>
}

type LobbyProps={
  pickPool:(i:Side,work:string)=>void;opts:Option[];choices:Pair<Option>;config:Config;setConfig:(c:Config)=>void
  change:(i:Side,k:string)=>void;swap:()=>void;launch:()=>void;openUnit:(f:Force)=>void;batch:Progress|null;stop:()=>void
  records:RecordGame[];lessons:Lesson[];watch:(g:RecordGame)=>void;onRecords:()=>void;onLearn:()=>void;loaded:boolean
}
function Lobby({opts,pickPool,choices,config,setConfig,change,swap,launch,openUnit,batch,stop,records,lessons,watch,onRecords,onLearn,loaded}:LobbyProps){
  const {mode,styles,trained,first,guide}=config
  const forces=useMemo(()=>choices.map(o=>o&&toForce(db,o.deck)),[choices[0]?.deck,choices[1]?.deck])
  const auto=mode==='auto',many=auto&&config.count>1
  const invalidSeed=fixedSeed(config.seed)===null
  const summary=matchStats(records.filter(g=>g.setup.mode===mode))
  const patch=(v:Partial<Config>)=>setConfig({...config,...v})
  const heading=['我方','对手']
  const actions=auto?many?'运行 '+config.count+' 局':'开始 AI 自对弈':'开始人机练习'
  return <div className="prism-layout">
    <div className="prism-card prism-setup">
      <fieldset disabled={!!batch}>
        <div className="prism-modes">
          <button aria-label="人机练习" aria-pressed={!auto} onClick={()=>patch({mode:'play'})}><UserRound/><span>人机练习<small>实战出牌，随时请求 AI 建议</small></span><i/></button>
          <button aria-label="AI 自对弈" aria-pressed={auto} onClick={()=>patch({mode:'auto'})}><Bot/><span>AI 自对弈<small>逐步观战，或批量测试卡组</small></span><i/></button>
        </div>
        <div className="prism-versus">
          {seats.map(i=>{
            const opt=choices[i],role=auto?'AI '+(i?'B':'A'):heading[i]
            if(!opt)return null
            const work=db.titles.get(opt.deck.series)!
            return <div key={i} className={'prism-side side'+i}>
              <div className="prism-role"><span className="prism-avatar">{!auto&&!i?<UserRound/>:<Bot/>}</span><span>{role}<small>{work.name}</small></span>
                <button className="prism-text" onClick={()=>openUnit(forces[i])}><Eye size={15}/>映射</button>
              </div>
              <label className="prism-pick"><span>作品</span>
                <span><select aria-label={role+'作品'} value={work.id} onChange={e=>pickPool(i,e.target.value)}>
                  {db.works.filter(w=>w.available||w.id===work.id||opts.some(o=>o.deck.series===w.id)).map(w=><option value={w.id} key={w.id}>{w.name} · {w.id}</option>)}
                </select><ChevronDown size={16}/></span>
              </label>
              <label className="prism-pick"><span>卡组 <small>{opt.source}</small></span>
                <span><select aria-label={role+'卡组'} value={opt.key} onChange={e=>change(i,e.target.value)}>
                  {opts.filter(o=>o.deck.series===work.id).map((o,index)=><option key={o.key} value={o.key}>{o.deck.name}{o.key===opt.key?'':' · '+db.titles.get(o.deck.series)?.name+' / '+o.source+' '+(index+1)}</option>)}
                </select><ChevronDown size={16}/></span>
              </label>
              <div className="prism-pick"><span>{!auto&&!i?'建议风格':'AI 风格'}</span>
                <div className="prism-choices">{STYLES.map(v=><button key={v} aria-pressed={styles[i]===v} onClick={()=>patch({styles:replace(styles,i,v)})}>{v}</button>)}</div>
              </div>
              <EffectCount force={forces[i]}/>
            </div>
          })}
          <div className="prism-vs"><b>VS</b><button className="icon" title="交换双方卡组和风格" aria-label="交换双方卡组和风格" onClick={swap}><ArrowRightLeft size={16}/></button></div>
        </div>
        {choices.some(o=>o?.source==='草稿补全')&&<p className="prism-caption">草稿已临时补至 50 张，工坊原卡组保持不变。</p>}
        <div className="prism-params">
          {auto&&<div className="prism-pick"><span>对局数量</span><div className="prism-choices">
            {[1,10,50,100].map(n=><button key={n} onClick={()=>patch({count:n})} aria-pressed={config.count===n}>{n} 局</button>)}
          </div></div>}
          {!many?<div className="prism-pick"><span>第一轮先手</span><div className="prism-choices">
            {seats.map(i=><button key={i} aria-pressed={first===i} onClick={()=>patch({first:i})}>{auto?(i?'AI B':'AI A'):heading[i]}</button>)}
          </div></div>:<p className="prism-pairnote"><ArrowRightLeft size={16}/>每两局使用相同起手，交换先手。停止时只保存完整的两局。</p>}
          {!many&&<Switch value={guide} toggle={v=>patch({guide:v})} sub="在每次 AI 出牌前暂停，允许你纠正">指导 AI</Switch>}
        </div>
        <div className="prism-seed">
          <label>固定种子<input type="text" inputMode="numeric" autoComplete="off" aria-label="固定种子"
            value={config.seed} placeholder="留空随机" aria-invalid={invalidSeed} aria-describedby="prism-seed-note"
            onInput={e=>patch({seed:e.currentTarget.value})}/></label>
          {!!config.seed&&<button type="button" className="prism-text" aria-label="清空固定种子" onClick={()=>patch({seed:''})}>清空</button>}
          <small id="prism-seed-note" role="status">{invalidSeed?'请输入 0 至 4294967295 的整数，或留空随机。':many?
            '每两局共用一个种子，下一组加 1，超过上限从 0 开始。':'相同卡组、顺序和种子可复现起手。'}</small>
        </div>
        <Switch value={config.thinking} toggle={v=>patch({thinking:v})} sub={many?'双方按已公开出牌估算应对，批量运行会更慢':'从公开牌表和历轮出牌估算应对。人机建议和本局 AI 同时生效'}>深思模式</Switch>
        <Switch value={trained} toggle={v=>patch({trained:v})} sub={lessons.length?'已有 '+lessons.length+' 条指导，会影响相似局面的选择':'纠正会保存在本机，供相似局面参考'}>应用指导记录</Switch>
      </fieldset>
      {batch?<div className="prism-progress" role="status"><span>正在对弈 {batch.done} / {batch.goal} 局</span><progress max={batch.goal} value={batch.done}/><button className="btn subtle" onClick={stop}><Square size={14}/>停止</button></div>:
        <button disabled={!loaded||!choices.every(Boolean)||invalidSeed} className="btn primary prism-launch" onClick={launch}><Swords size={19}/>{loaded?actions:'正在读取本地存档'}</button>}
    </div>
    <aside className="prism-aside">
      <section className="prism-card prism-intro">
        <div className="prism-kicker"><Orbit size={16}/> PRISM FRONT</div>
        <h2>棱镜战线</h2><p>6 轮 · 3 条战线 · 每轮最多出 2 张</p>
        <small>原创练习规则。点「映射」查看每张牌的结算方式和联动目标。实战逐步显示结果，战绩仅供本规则下的练习参考。</small>
      </section>
      <section className="prism-card prism-recent">
        <div className="prism-section"><h3>{label(mode)}战绩</h3><button className="prism-text" disabled={!!batch} onClick={onRecords}>全部记录<ChevronRight size={15}/></button></div>
        <div className="prism-kpis">
          <div><b>{summary.n}</b><small>已完成</small></div>
          <div><b>{pct(summary.a,summary.n)}</b><small>{auto?'A 方':'我的'}胜率</small></div>
          <div><b>{summary.tied}</b><small>平局</small></div>
        </div>
        <div className="prism-mini">
          {records.length===0?<div className="prism-placeholder"><History size={23}/><span>完成首局后，可在这里逐步复盘。</span></div>:
            records.slice(0,3).map(g=><button key={g.id} onClick={()=>watch(g)} disabled={!!batch}><span>{desc(g)}<small>{label(g.setup.mode)} · {stamp(g.date)}</small></span><b>{g.score.join(' : ')}</b><Play size={14}/></button>)}
        </div>
        <button className="prism-text" disabled={!!batch} onClick={onLearn}><GraduationCap size={17}/>查看指导记录 · {lessons.length}<ChevronRight size={14}/></button>
      </section>
    </aside>
  </div>
}


type TableProps={
  game:RecordGame;replay:boolean;at:number;running:boolean;autoplay:boolean;lessons:Lesson[];guide:boolean
  changeGuide:(v:boolean)=>void;progress:(g:RecordGame,done:boolean,sample?:Lesson)=>void
  watch:(g:RecordGame,n?:number)=>void;retry:(s:Setup,keep:boolean)=>void;correct:(s:Setup,steps:Step[])=>void
  learn:(sample:Lesson)=>void;archive:()=>void
}

function Table({game,replay,at,running,autoplay,lessons,guide,changeGuide,progress,watch,retry,correct,archive,learn}:TableProps){
  const {setup:s,steps}=game
  const auto=s.mode==='auto'
  const [moving,setMoving]=useState(autoplay)
  const [cursor,seek]=useState(at)
  const [speed,setSpeed]=useState(1)
  const [slot,select]=useState(-1)
  const [hint,prompt]=useState(false)
  const [pick,setPick]=useState<Action|null>(null)
  const [note,explain]=useState('')
  const frames=useMemo(()=>reconstruct(s,steps),[game])
  const pos=replay?cursor:steps.length
  const frame=frames[pos],b=frame.board,t=b.turn
  const prev=pos>0?frames[pos-1].board:null
  const decision=steps[pos-1]
  const end=b.over,me=isMe(b,s)
  const coach=guide&&!me&&!end&&!replay
  const input=!end&&!replay&&(me||coach)
  const predictions=useMemo(()=>end||replay?[]:decide(s,b,lessons),[b,s,lessons,replay])
  const best:Advice|undefined=predictions[0]
  const party=auto||replay||coach?t:0
  const side=b.state[party],tokens=s.sides[party].tokens
  const card=slot<0?null:tokens[side.hand[slot]]
  const chosen=card&&card.cost<=side.energy
  const suggested=best&&(hint||coach)?best:undefined
  const suggestedToken=suggested&&s.sides[t].tokens[suggested.a.token]
  const canPass=predictions.length===1
  const armed=!!pick&&legal(s,b,pick)
  const teaching=coach&&armed&&best&&!sameAction(pick!,best.a)
  const nextIsAi=!end&&steps[pos]?.by!=='human'&&steps[pos]?.by!=='hint'
  const nextAuto=running&&!end&&(replay?moving:!me&&!coach&&(!auto||moving))
  const callback=useRef(()=>{})
  const [visible,setVisible]=useState(!document.hidden)
  const changed=!!decision&&!!prev&&decision.token!==-1
  const projected=armed&&pick&&pick.token>=0?place(s,t,b.state[t],b.state[other(t)],pick,false):null
  const quick=()=>{
    if(end||!auto||replay)return
    const moves=steps.slice()
    let board=b
    while(!board.over){
      const move=autoDecision(s,board,lessons)
      moves.push(move)
      board=apply(s,board,move).board
    }
    reset();progress({...game,date:Date.now(),steps:moves,score:scores(board)},true)
  }
  function reset(){select(-1);prompt(false);setPick(null);explain('')}
  function act(a:Action,by:Step['by']){
    if(replay||end||!legal(s,b,a)||!best)return
    const sample=by==='coach'&&!sameAction(a,best.a)?lesson(s,b,best.a,a,note):undefined
    const move:Step={token:a.token,lane:a.lane,trace:decisionTrace(s,predictions),by:by==='coach'&&!sample?'ai':by,trained:by!=='human'&&!sample&&best.bias>.01,
      ...(sample?{proposed:best.a,note:sample.note}:{})}
    const next=apply(s,b,move).board
    reset()
    progress({...game,steps:[...steps,move],date:Date.now(),score:scores(next)},next.over,sample)
  }
  function jump(n:number){reset();setMoving(false);seek(Math.min(steps.length,Math.max(0,n)))}
  function forward(){
    if(replay){if(pos+1>=steps.length)setMoving(false);seek(Math.min(pos+1,steps.length));reset()}
    else if(best&&!me)act(best.a,'ai')
  }
  callback.current=forward
  useEffect(()=>{
    const fn=()=>setVisible(!document.hidden)
    document.addEventListener('visibilitychange',fn)
    return ()=>document.removeEventListener('visibilitychange',fn)
  },[])
  useEffect(()=>{
    if(!nextAuto||!visible)return
    const timer=window.setTimeout(()=>callback.current(),(auto||replay?1320:1050)/speed)
    return ()=>window.clearTimeout(timer)
  },[pos,visible,nextAuto,speed])
  function toggleGuide(v:boolean){
    changeGuide(v);reset()
    if(auto)setMoving(!v)
  }
  const pickCard=(i:number)=>{
    if(auto&&!me&&!replay&&!coach){setMoving(false);changeGuide(true)}
    if(replay)setMoving(false)
    select(i===slot?-1:i);setPick(null)
  }
  const laneSelect=(lane:number)=>{
    if(!input||!chosen)return
    setPick({token:side.hand[slot],lane})
  }
  const tracked=auto||replay
  const lastChange=decision&&prev?contest(s,prev.turn)+' · '+describe(s,prev.turn,decision):'双方起手各抽 5 张，'+contest(s,s.first)+'先手'
  const current=me?'轮到你出牌':coach?'等待你指导 '+contest(s,t):contest(s,t)+(nextAuto?' 正在决策':' 待行动')
  const scoreText=outcome(game)
  return <div className="prism-match">
    <section className="prism-field">
      <div className="prism-matchtop">
        <b><span>{replay?'对局回放':label(s.mode)}</span><small>第 {b.round} / {ROUNDS} 轮{s.thinking?' · 深思':''}</small></b>
        {(!end&&!replay)&&<Switch value={guide} toggle={toggleGuide}><GraduationCap size={17}/>指导 AI</Switch>}
        {replay&&<small>{stamp(game.date)}</small>}
        {!replay&&end&&<button className="prism-text" onClick={()=>watch(game)}><Play size={14}/>逐步回放</button>}
      </div>
      {tracked&&(!end||replay)&&<div className="prism-controls">
        {replay&&<button aria-label="回到起手" onClick={()=>jump(0)} disabled={!cursor}><SkipBack size={16}/></button>}
        {replay&&<button aria-label="上一步" onClick={()=>jump(pos-1)} disabled={!cursor}><ChevronLeft size={16}/></button>}
        <button onClick={()=>{
          if(end&&replay)jump(0)
          if(coach)toggleGuide(false)
          else setMoving(!moving)
        }}>{moving&&!end?<Pause size={15}/>:<Play size={15}/>}{end?'重播':moving?'暂停':coach?'自动':'播放'}</button>
        <button onClick={()=>{setMoving(false);forward()}} disabled={end} aria-label={replay?'下一步':'单步'}><StepForward size={16}/>{replay?'':'单步'}</button>
        {replay?<><input aria-label="回放进度" type="range" min={0} max={steps.length} value={cursor} onChange={e=>jump(Number(e.target.value))}/><small>{cursor}/{steps.length}</small></>:<span className="prism-spacer"/>}
        <button aria-label="切换播放速度" onClick={()=>setSpeed(speed===1?2:speed===2?4:1)}>{speed}×</button>
        <button onClick={()=>replay?jump(steps.length):quick()} disabled={end} aria-label={replay?'跳到结局':'直接结算'}>{replay?<SkipForward size={16}/>:<><FastForward size={15}/>直接结算</>}</button>
      </div>}
      <div className="prism-board">
        <div className="prism-score">
          {seats.map(i=>{
            const p=b.state[i]
            return <div key={i} className={'side'+i+(t===i&&!end?' active':'')}>
              <span className="prism-avatar">{s.mode==='play'&&!i?<UserRound/>:<Bot/>}</span>
              <div className="prism-army"><b>{contest(s,i)} <small>{s.styles[i]}</small></b>
                <span title={s.sides[i].label}>{s.sides[i].label}</span>
                <small>卡文动作 {compiledCount(s.sides[i])} 张</small>
                <small><Zap size={13}/>{p.energy}<Layers3 size={13}/>{p.hand.length}<i/>{end?'完赛':p.spent===2?'已结束':'余 '+(2-p.spent)+' 手'}</small>
              </div>
              <strong key={p.score}>{p.score}</strong>
            </div>
          })}
          <b>:</b>
        </div>
        <div className="prism-lanes">
          {lanes.map(i=>{
            const [a,c]=b.state
            const diff=a.power[i]-c.power[i]
            const focus=i===b.focus
            const selected=pick?.lane===i
            const clue=suggested?.a.lane===i&&!armed
            const last=changed&&decision.lane===i&&!frame.result
            return <button key={i} onClick={()=>laneSelect(i)} disabled={!input||!chosen} aria-label={'选择'+SITES[i]}
                className={(focus?'focus ':'')+(selected?'chosen ':'')+(clue?'clue ':'')+(last?'hit':'')} aria-pressed={selected}>
              <span>{focus&&<Target size={15}/>}{SITES[i]}<i>{awardAt(b,i)} 分</i></span>
              <div className="prism-duel">
                {seats.map(j=>{
                  const here=b.state[j].power[i]
                  const future=projected?projected[j===t?0:1].power[i]:here
                  return <b key={j} className={'side'+j+(here>b.state[other(j)].power[i]?' higher':'')}>{here}{future!==here&&<small>{future>here?'+':''}{future-here}</small>}</b>
                })}
                <i>vs</i>
              </div>
              <div className="prism-gauge"><i style={{width:(100*(a.power[i]+.3)/(a.power[i]+c.power[i]+.6))+'%'}}/></div>
              <small>{selected?'已选目标':clue?'建议目标':input&&chosen?'选择此路':diff===0?'平分战力':contest(s,diff>0?0:1)+'领先'}</small>
              {b.round<6&&!!(a.carry[i]+c.carry[i])&&<small className="prism-carry">下轮预留 {a.carry[i]} ∶ {c.carry[i]}</small>}
            </button>
          })}
        </div>
        <p key={pos} className="prism-last" aria-live="polite"><Activity size={15}/><span>{lastChange}{frame.result&&<strong> · 第 {frame.result.round} 轮 +{frame.result.award[0]} ∶ +{frame.result.award[1]}</strong>}</span></p>
        <StepEffects show={prev&&(replay||s.mode==='auto'||prev.turn===0)?s.sides[prev.turn]:undefined} events={frame.effects} label={'第 '+pos+' 步结算'}/>
      </div>
      {end?<div className="prism-finish">
        <Trophy size={34}/><h2>{scoreText} · {game.score.join(' ∶ ')}</h2>
        <p>{steps.length} 次行动 · 采纳建议 {steps.filter(a=>a.by==='hint').length} 次 · 纠正 {steps.filter(a=>a.by==='coach').length} 次</p>
        <div className="prism-row">
          <button className="btn primary" onClick={()=>retry(s,false)}><RotateCcw size={16}/>再来一局</button>
          <button className="btn subtle" onClick={()=>retry(s,true)}>原起手重试</button>
          <button className="btn subtle" onClick={archive}>查看战绩</button>
        </div>
      </div>:<>
        <div className="prism-roundline">
          <b>{replay?contest(s,t)+' · 手牌':current}</b>
          <span>能量 <b>{side.energy}</b> · 牌库 {side.deck.length}</span>
        </div>
        <div className={'prism-hand side'+party}>
          {side.hand.map((id,i)=>{
            const v=tokens[id],affordable=v.cost<=side.energy
            return <button key={i+'-'+id} disabled={!replay&&!auto&&!input} aria-pressed={slot===i} onClick={()=>pickCard(i)}
              style={unitHue(v)} title={v.name+' · '+effectText(v)} data-fx={executable(v)}
              className={(!affordable?'locked ':'')+(slot===i?'picked ':'')+(suggested?.a.token===id&&slot===-1?'best':'')}>
              <span><strong><Zap size={13}/>{v.cost}</strong><b>{v.power}<ChevronsUp size={14}/></b></span>
              <span className="prism-sigil"><UnitIcon v={v}/></span>
              <span className="prism-uname">{v.name}</span><small className={v.fx?.length?'fx-label':''}>{effectName(v)}</small>
            </button>
          })}
        </div>
        {card&&<div className="prism-tip"><b>{card.name} · {effectName(card)}</b> {effectText(card)} {!chosen&&<strong>能量不足</strong>} <small>{db.byId.has(card.key)?displayId(db.byId.get(card.key)!):card.key}</small></div>}
        {card&&<EffectTargets key={card.key} unit={card} force={s.sides[party]} owner={side}/>}
        {input&&<div className="prism-buttons">
          <span>{armed&&pick?(pick.token<0?'结束本轮':describe(s,t,pick)):canPass?'能量不足，可结束本轮':chosen?'请选择上方战线':coach?'选其他手牌和战线即可纠正':'先选手牌，再选战线'}</span>
          {me?<button className="prism-text" onClick={()=>prompt(!hint)} aria-expanded={hint}><Lightbulb size={16}/>{hint?'收起建议':'AI 建议'}</button>:null}
          <button className="btn subtle" onClick={()=>coach?(best&&sameAction(best.a,PASS)?act(PASS,'ai'):(select(-1),setPick(PASS))):act(PASS,'human')}>结束本轮</button>
          <button className="btn primary" disabled={!armed} onClick={()=>pick&&act(pick,coach?'coach':'human')}>{teaching?'纠正并执行':coach?'确认执行':'出牌'}</button>
        </div>}
        {teaching&&<input type="text" className="prism-note" aria-label="纠正说明" maxLength={180} placeholder="可选，记下纠正理由供复盘，例如优先守住 2 分路" value={note} onChange={e=>explain(e.target.value)}/>}
        {suggested&&<div className="prism-advice">
          <div><Sparkles size={17}/><b>{coach?'AI 计划':'建议'} · {describe(s,t,suggested.a)}</b>
            <button onClick={()=>act(suggested.a,coach?'ai':'hint')} className="btn subtle"><Check size={14}/>{coach?'按 AI 计划执行':'采纳建议'}</button>
          </div>
          <p>{suggested.reason}</p>
          {!!suggestedToken?.fx?.length&&<p className="fx-hint">{effectName(suggestedToken)}　{effectText(suggestedToken)}</p>}
          {predictions.length>1&&!coach&&<details><summary>其他候选</summary>{predictions.slice(1,3).map((m,i)=><p key={i}><b>{describe(s,t,m.a)}</b> · {m.reason}</p>)}</details>}
        </div>}
        {replay&&nextIsAi&&<button className="prism-text prism-correct" onClick={()=>correct(s,steps.slice(0,pos))}><GraduationCap size={16}/>从这里开始指导 AI</button>}
        {!input&&!replay&&!auto&&<div className="prism-tip">AI 正在选择行动。打开「指导 AI」可在出牌前查看和修改其计划。</div>}
      </>}
    </section>
    <aside className="prism-aside">
      <div className="prism-card prism-transcript">
        <div className="prism-section"><h3><ListChecks size={17}/>行动记录</h3><span>{pos} 步</span></div>
        {replay&&<EffectSteps frames={frames} pos={pos} jump={jump}/>}
        {prev&&decision.by==='ai'&&!end&&!replay&&!coach&&<button onClick={()=>correct(s,steps.slice(0,-1))} className="prism-text prism-correct"><GraduationCap size={16}/>回到上一步指导 AI</button>}
        <Timeline {...{game,frames,pos,replay,jump}}/>
        <div className="prism-section prism-logfooter">
          <small>种子 {s.seed}</small>
          <button className="prism-text" onClick={()=>saveJSON('棱镜战线-'+game.id,game)}><FileDown size={15}/>导出 JSON</button>
        </div>
      </div>
      <div className="prism-card prism-recap">
        <div className="prism-section"><h3>每轮得分</h3><span>{s.trained?'已启用指导':'基础策略'}</span></div>
        <div>{frames.slice(0,pos+1).map(f=>f.result&&<span key={f.result.round}><small>R{f.result.round}</small><b>{f.result.award.join(' ∶ ')}</b></span>)}
          {!pos||!frames.slice(0,pos+1).some(f=>f.result)?<p>每轮结束，战力较高的一方获得该路分数。战力相同则双方不得分。</p>:null}
        </div>
      </div>
    </aside>
    {replay&&<DecisionLab game={game} pos={pos} lessons={lessons} learn={learn} onFork={steps=>correct({...s,mode:'play'},steps)}/>}
  </div>
}

function UnitIcon({v}:{v:Token}){
  if(executable(v))return <Sparkles strokeWidth={1.55}/>
  if(v.fx?.length)return <Swords strokeWidth={1.55}/>
  const Icon=({支援:Orbit,突进:ChevronsUp,压制:Target,驻留:Flag,补给:Layers3,侦察:Eye,守备:Shield,部署:Swords,连携:Sparkles,强化:Activity,充能:Zap})[v.skill]
  return <Icon strokeWidth={1.55}/>
}
function Timeline({game,frames,pos,replay,jump}:{game:RecordGame;frames:Frame[];pos:number;replay:boolean;jump:(i:number)=>void}){
  const node=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const box=node.current,active=box?.querySelector('.current') as HTMLElement|null
    if(active&&box)box.scrollTop=active.offsetTop+active.clientHeight-box.clientHeight+18
    else if(box)box.scrollTop=0
  },[pos])
  return <div className="prism-timeline" ref={node}>
    {game.steps.length===0&&<p>每一步出牌、建议与纠正都会记录在本机。本局结束后即可回放。</p>}
    {game.steps.map((step,index)=>{
      const b=frames[index].board,t=b.turn,result=frames[index+1].result
      return <button key={index} disabled={!replay} className={'side'+t+(index===pos-1?' current':'')+(index>=pos?' future':'')} onClick={()=>jump(index+1)}>
        <i>{String(index+1).padStart(2,'0')}</i>
        <span><small>R{b.round} · {contest(game.setup,t)} · {byName[step.by]}{step.trained?' · 参考指导':''}</small>
          <b>{describe(game.setup,t,step)}</b>
          {step.proposed&&<small>原计划 {describe(game.setup,t,step.proposed)}</small>}
          {step.note&&<small>备注 · {step.note}</small>}
          {frames[index+1].effects?.map((event,i)=><small key={i} className="fx-log" data-op={event.op}>{i+1}. {event.text}</small>)}
          {result&&<em>本轮 +{result.award[0]} ∶ +{result.award[1]}　累计 {result.totals.join(' ∶ ')}</em>}
        </span>
      </button>
    })}
  </div>
}


function Archive({records,watch,filter,setFilter,removeAsk,lobby,loaded}:{
  records:RecordGame[];watch:(g:RecordGame,pos?:number)=>void;filter:string;setFilter:(s:string)=>void;removeAsk:(ask:DeleteAsk)=>void;lobby:()=>void;loaded:boolean
}){
  const [limit,more]=useState(16)
  const [query,search]=useState('')
  const [mode,select]=useState('')
  const groups=new Map<string,RecordGame>()
  for(const row of records)if(row.setup.batch&&!groups.has(row.setup.batch))groups.set(row.setup.batch,row)
  const items=useMemo(()=>records.filter(g=>(!mode||g.setup.mode===mode)&&(!filter||filter===g.setup.batch)&&(!query.trim()||
    [desc(g),...g.setup.sides.map(f=>f.series),g.setup.seed,g.id].join(' ').toLowerCase().includes(query.toLowerCase().trim()))),[records,filter,query,mode])
  function pickBatch(batch:string){more(16);setFilter(batch);if(batch){select('');search('')}}
  const data=matchStats(items)
  if(!loaded)return <p>正在读取记录…</p>
  if(!records.length)return <div className="prism-card prism-blank"><History/><h2>还没有完成的对局</h2><p>在练习场完成一局后，即可回看每一步选择和比分变化。</p><button className="btn primary" onClick={lobby}>去对局</button></div>
  const a=items.every(g=>g.setup.mode==='play')?'我方':'A 方'
  const b=items.every(g=>g.setup.mode==='play')?'对手':'B 方'
  const roll=items[0]
  return <div className="prism-card prism-archive">
    <div className="prism-filters">
      <input type="search" placeholder="搜索卡组、作品、种子" aria-label="搜索对局" value={query} onChange={e=>{more(16);search(e.target.value)}}/>
      <select value={mode} aria-label="对局模式" onChange={e=>{more(16);select(e.target.value);if(e.target.value==='play')setFilter('')}}>
        <option value="">全部模式</option><option value="play">人机练习</option><option value="auto">AI 自对弈</option>
      </select>
      {!!groups.size&&<select aria-label="批次" value={filter} onChange={e=>pickBatch(e.target.value)}><option value="">全部批次</option>
        {Array.from(groups,([key,g])=><option key={key} value={key}>{stamp(g.date)}　{desc(g)}</option>)}
      </select>}
      <button className="btn subtle" disabled={!items.length} onClick={()=>saveCSV(items)}><FileDown size={15}/>战绩 CSV</button>
      <button className="btn subtle" disabled={!items.length} onClick={()=>saveJSON('棱镜战线-对局记录',items)}><FileDown size={15}/>完整记录</button>
    </div>
    {roll?<><div className="prism-stats">
      <div className="prism-section"><h3>{filter?'批次分析 · '+desc(roll):'战绩分析'}</h3>
        {filter&&<button className="prism-text" onClick={()=>setFilter('')}>全部对局 <X size={13}/></button>}
      </div>
      <div className="prism-kpis">
        <div><b>{data.n}</b><small>已完成</small></div>
        <div><b>{pct(data.a,data.n)}</b><small>{a}胜率</small></div>
        <div><b>{pct(data.b,data.n)}</b><small>{b}胜率</small></div>
        <div><b>{pct(data.first,data.n)}</b><small>先手胜率</small></div>
        <div><b>{(data.ascore/data.n).toFixed(1)} : {(data.bscore/data.n).toFixed(1)}</b><small>场均得分</small></div>
        <div><b>{data.taught}</b><small>纠正次数</small></div>
      </div>
      <div className="prism-share"><b style={{width:pct(data.a,data.n)}}/><i style={{width:pct(data.b,data.n)}}/></div>
      <div className="prism-section"><span>{a}胜 {data.a} 局</span><span>平 {data.tied} 局</span><span>{b}胜 {data.b} 局</span></div>
      {filter&&<p>{a}先手 {data.afirst} 局，胜率 {pct(data.afirstWins,data.afirst)}。后手 {data.n-data.afirst} 局，胜率 {pct(data.a-data.afirstWins,data.n-data.afirst)}。</p>}
    </div>
    {filter&&<PairReport games={items} watch={watch}/>}
    <ArenaReport items={items} watch={watch}/>
    <UnitReport games={items} watch={watch}/>
    <ClosingDrill games={items} watch={watch}/>
    <div className="prism-section"><h3>逐局记录</h3>{filter&&<button className="prism-text" onClick={()=>removeAsk({table:'matches',ids:items.map(r=>r.id),text:'删除此批次当前筛选出的 '+items.length+' 条记录？'})}>删除本批所选记录</button>}</div>
    {items.slice(0,limit).map(g=><div key={g.id} className="prism-record">
      <div><b>{label(g.setup.mode)}</b><small>{stamp(g.date)}</small></div>
      <div title={desc(g)}><b>{desc(g)}</b><small>{g.setup.styles.join(' / ')} · {sideName(g.setup,g.setup.first)}先手 · {g.steps.length} 步 · 种子 {g.setup.seed}</small></div>
      <div><b>{g.score.join(' ∶ ')}</b><small>{outcome(g)}</small></div>
      <div>{g.setup.batch&&!filter&&<button className="prism-text" onClick={()=>pickBatch(g.setup.batch!)}>同批</button>}
        <button className="btn subtle" onClick={()=>watch(g)}><Play size={14}/>回放</button>
        <button className="icon" title="删除这局" aria-label="删除这局" onClick={()=>removeAsk({table:'matches',ids:[g.id],text:'删除这场对局及完整回放？'})}><Trash2 size={15}/></button>
      </div>
    </div>)}
    {limit<items.length&&<button className="btn subtle prism-more" onClick={()=>more(limit+32)}>显示更多 · 剩余 {items.length-limit} 局</button>}
    </>:<p className="prism-blank">没有符合条件的记录</p>}
  </div>
}

function Lessons({lessons,removeAsk,practice}:{lessons:Lesson[];removeAsk:(ask:DeleteAsk)=>void;practice:()=>void}){
  const [limit,setLimit]=useState(20)
  return <div className="prism-card prism-archive">
    <div className="prism-section"><h3><GraduationCap size={18}/>指导 AI</h3>
      {!!lessons.length&&<button className="btn subtle" onClick={()=>saveJSON('棱镜战线-指导记录',lessons)}><FileDown size={16}/>导出指导</button>}
    </div>
    <p>AI 在本机给合法行动打分。它优先采用你在相同局面的最新纠正，在相似局面参考费用、技能、目标和战力差。启用后最多使用最近 180 条指导。备注仅供复盘，删除指导不会改动已结束的对局。</p>
    {!lessons.length?<div className="prism-blank"><GraduationCap/><h2>试着指导一次 AI</h2><p>在 AI 行动前选另一张手牌或战线，点击「纠正并执行」。之后就能在这里查看和删除。</p><button className="btn primary" onClick={practice}>开启指导练习</button></div>:
      lessons.slice(0,limit).map(l=><div key={l.id} className="prism-lesson"><div><small>{stamp(l.date)} · {l.name} · 第 {l.round} 轮 · 剩余 {l.energy} 能量</small>
        <b>{l.from} <ArrowRight size={15}/> <strong>{l.to}</strong></b>{l.note&&<p>{l.note}</p>}</div>
        <button className="icon" aria-label="删除这条指导" onClick={()=>removeAsk({table:'lessons',ids:[l.id],text:'删除这条指导并停止应用这一偏好？'})}><Trash2 size={16}/></button>
      </div>)}
    {lessons.length>limit&&<button className="btn subtle prism-more" onClick={()=>setLimit(limit+20)}>显示更多</button>}
  </div>
}

function Popup({pop,close,remove}:{pop:Pop;close:()=>void;remove:(ask:DeleteAsk)=>void}){
  const root=useRef<HTMLDialogElement>(null)
  const [onlyFx,showFx]=useState(false)
  useEffect(()=>{
    const dialog=root.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  const title=pop.name==='guide'?'棱镜战线 · 练习规则':pop.name==='units'?'战术单位映射':pop.name==='remove'?'删除记录':'替换未结束的对局'
  return <dialog ref={root} className="prism-popup" aria-label={title} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div><div className="prism-section"><h3>{title}</h3><button className="icon" onClick={close} aria-label="关闭"><X size={20}/></button></div>
      {pop.name==='guide'?<>
        <p>这是一套原创三路对战练习规则，使用 50 张主卡的参数和可识别的卡文片段。行动点卡不参与战斗，战绩仅反映这套规则下的表现。</p>
        <h4>选一张牌，再选一条战线</h4>
        <p>开局抽 5 张。每轮双方交替行动，每人最多出 2 张，也可以提前结束本轮。闪电代表消耗的能量，双箭头代表基础战力。战力会叠加在对应战线，部分技能还能影响其他战线。</p>
        <h4>赢下战线，争夺轮换的 2 分路</h4>
        <p>双方行动结束后，各路战力较高的一方得分。金色目标路值 2 分，其余各 1 分，战力相同无人得分。共 6 轮，总分高者获胜，同分为平局。</p>
        <p>每轮结束后清空战力和能量，保留手牌并补至 5 张，交换先手。每轮基础能量从 4 逐轮增加至 9。</p>
        <h4>卡文动作如何结算</h4>
        <p>卡文动作只保留可识别的片段和映射说明列出的条件。超出范围的检索仅部署基础战力，其他未匹配单位使用基础技能。选中手牌看作用方式，出牌后看结算明细，回放时可用「上一处」和「下一处」定位。</p>
        <p>卡文中每 500 BP 折算 1 点战力，增减战力的单项幅度最多 8 点，击破按单独门槛判定。己方激活 1 张 AP 折算 1 点能量。指定友方或敌方的效果作用于所选战线。低费衔接加成要求本轮或上一轮打出过匹配的底座。</p>
        <h4>两种指导方式</h4>
        <p>轮到你时点「AI 建议」，可以直接采纳。打开「指导 AI」，在 AI 行动前选择其他手牌或落点，点击「纠正并执行」。系统会记录你的选择。也可回放至某一步，再从该局面开始指导。</p>
        <p>AI 会评估每个合法出牌方案，考虑得分、战力差、下轮收益和第二手选择。它看不到对方手牌和牌库次序。「抢攻」偏重目标路，「稳守」偏重驻守，「均衡」兼顾各路。</p>
        <h4>基础技能</h4>
        {Object.entries(instructions).map(([k,v])=><p key={k}><b>{k}</b>　{v}</p>)}
      </>:pop.name==='units'?<>
        <p>{pop.force.series} · {pop.force.label}</p>
        <EffectCount force={pop.force}/>
        <p>费用与 AP 折算为 1 至 6 点能量，基础战力由 BP、费用和类型估算。卡文动作来自可识别片段，仅按下列说明执行。超出范围的检索仅部署基础战力。</p>
        {compiledCount(pop.force)>0&&<Switch value={onlyFx} toggle={showFx}>只看有卡文动作的单位</Switch>}
        {pop.force.tokens.filter(t=>!onlyFx||executable(t)).map(t=><div key={t.key} style={unitHue(t)} className="prism-unit" data-fx={executable(t)}>
          <div><b>{t.name} × {t.count}</b><span><Zap size={14}/>{t.cost} <ChevronsUp size={14}/>{t.power}</span></div>
          <small>{db.byId.has(t.key)?displayId(db.byId.get(t.key)!):t.key} · {effectName(t)}</small>
          <small className={t.fx?.length?'fx-detail':''}>{effectText(t)}</small>
          <EffectTargets unit={t} force={pop.force}/>
          {!t.fx?.length&&<small>基础技能依据　{db.byId.has(t.key)&&practiceSignal(db.byId.get(t.key)!)?.reason||'类型、关键词、触发或基础参数'}</small>}
        </div>)}
      </>:<>
        <p>{pop.name==='remove'?pop.item.text+' 删除后无法恢复。':'开始后，当前未完成的练习会被新局替换。已经保存的战绩和指导记录不会改变。'}</p>
        <div className="prism-row"><button className="btn subtle" onClick={close}>取消</button>
          {pop.name==='remove'?<button className="btn primary" onClick={()=>remove(pop.item)}>确认删除</button>:<button className="btn primary" onClick={pop.proceed}>替换并开始</button>}
        </div>
      </>}
    </div>
  </dialog>
}
