import {useEffect,useMemo,useRef,useState,type CSSProperties} from 'react'
import {ArrowRightLeft,Check,ChevronDown,Dices,History,LayoutGrid,Pause,Play,Plus,Square,Trophy,UsersRound,X} from 'lucide-react'
import {db,makeID,useApp} from './state.tsx'
import {emptyDeck,tally,validate,type Deck} from './cards.ts'
import {fill,selectColor} from './analysis.ts'
import {plansFor} from './engines.ts'
import {STYLES,type Force,type RecordGame,type Style} from './battle.ts'
import type {Lesson} from './coach.ts'
import {fmtRate,rememberForce} from './arenaReport.ts'
import {
  CYCLES,MAX_TEAMS,gamesNeeded,leagueDeckKey,leagueHistory,leagueResults,playFixture,scheduleLeague,validSeed,
  type LeagueBatch,type LeagueSchedule,
} from './league.ts'
import './league.css'

type Option={deck:Deck;source:string;key:string}
type Props={
  options:Option[];lessons:Lesson[];records:RecordGame[]
  onAdd:(group:RecordGame[])=>Promise<void>;watch:(game:RecordGame,at?:number)=>void;busy:(active:boolean)=>void
}
type Slot={work:string;key:string}
type Progress={schedule:LeagueSchedule;done:number;paused:boolean;stopping:boolean}
type Task={paused:boolean;stop:boolean;wake?:()=>void}
const team=(i:number)=>'ABCDEF'[i]??String(i+1)
const teamHue=['#be9cff','#63dadd','#ffba6c','#96d380','#ff95b6','#82b0ff']
const teamColor=(i:number)=>({'--lg-team':teamHue[i%teamHue.length]} as CSSProperties)
const stamp=(ms:number)=>new Date(ms).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})
const nextSeed=()=>String(Math.floor(Math.random()*4294967296))
const unique=(options:Option[])=>{
  const picked=new Map<string,Option>()
  for(const {deck,source} of options){
    const key=leagueDeckKey(db,deck)
    if(!picked.has(key)&&!validate(db,deck,true).length)picked.set(key,{key,deck,source})
  }
  return [...picked.values()]
}

function choices(work:string,shortlist:Option[],format:Deck['format']){
  if(!work)return shortlist
  const title=db.titles.get(work)
  if(!title)return []
  const list=shortlist.filter(o=>o.deck.series===work)
  for(const plan of plansFor(db,title,format)){
    if(plan.deck)list.push({deck:plan.deck,key:plan.key,source:'自动组牌'})
  }
  if(!list.length){
    const start=emptyDeck(title,'均衡练习',format)
    const draft=fill(db,start,selectColor(db,start),'均衡',{mixed:true})
    if(draft)list.push({deck:draft.deck,key:work,source:'自动补全'})
  }
  return unique(list)
}

function Entry({pick,pool,i,picks,change,remove}:{
  pick:Slot;pool:Option[];i:number;picks:Slot[];change:(value:Slot)=>void;remove:()=>void
}){
  const chosen=pool.find(o=>o.key===pick.key)
  const stats=chosen&&tally(db,chosen.deck)
  const used=(key:string)=>picks.some((slot,n)=>i!==n&&slot.key===key)
  const full=pool.length>0&&pool.every(o=>used(o.key))
  return <div className="lg-entry" style={teamColor(i)}>
    <b className="lg-letter">{team(i)}</b>
    <label className="lg-select">
      <select aria-label={team(i)+' 队作品'} value={pick.work} onChange={e=>change({work:e.target.value,key:''})}>
        <option value="">工坊与已保存</option>
        {db.works.map(w=><option key={w.id} value={w.id}>{w.custom?'自建 · ':''}{w.name}</option>)}
      </select><ChevronDown size={15}/>
    </label>
    <label className="lg-select">
      <select aria-label={team(i)+' 队牌组'} disabled={!pool.length||full} value={chosen?.key??''}
        onChange={e=>change({...pick,key:e.target.value})}>
        {!chosen&&<option value="" disabled>{full?'本组均已参赛':pool.length?'请选择牌组':'暂无可用牌组'}</option>}
        {pool.map(o=><option value={o.key} key={o.key} disabled={used(o.key)}>
          {o.deck.name} · {o.source}{!pick.work?' · '+db.titles.get(o.deck.series)?.name:''}{used(o.key)?'（已选）':''}
        </option>)}
      </select><ChevronDown size={15}/>
    </label>
    <span className="lg-summary">{chosen&&stats?
      <>{db.titles.get(chosen.deck.series)?.name} · {chosen.source} · {stats.kinds.角色} 角色 / {stats.kinds.事件} 事件 / {stats.kinds.场地} 场地</>:
      !pool.length?'该来源暂无通过检查的 50 张牌组，请切换作品。':full?'请选择另一部作品。':'请重新选择可用的牌组。'}</span>
    <button className="icon lg-remove" aria-label={'移除 '+team(i)+' 队'} disabled={picks.length<=2} onClick={remove}><X size={16}/></button>
  </div>
}

function SetupForm({options,lessons,start}:Pick<Props,'options'|'lessons'>&{start:(schedule:LeagueSchedule)=>void}){
  const {deck,alert}=useApp()
  const list=useMemo(()=>unique(options),[options,db.works.length])
  const [picks,setPicks]=useState<Slot[]>(()=>Array.from({length:Math.max(2,Math.min(3,list.length))},(_,i)=>({work:'',key:list[i]?.key??''})))
  const [cycles,setCycles]=useState<number>(2)
  const [style,setStyle]=useState<Style>('均衡')
  const [seed,setSeed]=useState(nextSeed)
  const [trained,setTrained]=useState(true)
  const pools=useMemo(()=>picks.map(p=>choices(p.work,list,deck.format)),[picks,list,deck.format])
  const valid=picks.every((p,i)=>pools[i].some(o=>o.key===p.key))&&new Set(picks.map(p=>p.key)).size===picks.length
  const seedOK=/^\d+$/.test(seed)&&validSeed(Number(seed))
  const count=picks.length,goal=gamesNeeded(count,cycles)
  function change(i:number,pick:Slot){
    const next=picks.slice()
    if(!pick.key){
      const pool=choices(pick.work,list,deck.format)
      const first=pool.find(o=>!picks.some((p,n)=>n!==i&&o.key===p.key))
      pick={...pick,key:first?.key??''}
    }
    next[i]=pick
    setPicks(next)
  }
  function run(){
    try{
      const forces=picks.map((p,i)=>rememberForce(db,pools[i].find(o=>o.key===p.key)!.deck))
      start(scheduleLeague(forces,{seed:Number(seed),id:makeID(),style,cycles,trained:trained&&!!lessons.length}))
      setSeed(nextSeed())
    }catch(e){alert(e instanceof Error?e.message:'检查参赛牌组后再试')}
  }
  return <div className="lg-layout">
    <section className="prism-card">
      <div className="prism-section"><h3><UsersRound size={18}/>参赛牌组</h3><small>{count} / {MAX_TEAMS} 队</small></div>
      <p>可从工坊选牌，或切换作品生成新牌组。同一套主卡只参赛一次。</p>
      <div className="lg-entrants">{picks.map((p,i)=>
        <Entry key={i} i={i} picks={picks} pick={p} pool={pools[i]} change={v=>change(i,v)}
          remove={()=>setPicks(picks.filter((_,n)=>n!==i))}/>)}</div>
      {count<MAX_TEAMS&&<button className="lg-add" onClick={()=>change(count,{work:'',key:''})}><Plus size={17}/>添加参赛牌组</button>}
    </section>
    <section className="prism-card lg-settings">
      <div className="lg-count"><div><small>预计对局</small><strong>{goal}<span> 局</span></strong></div>
        <div>{count*(count-1)/2} 组对阵<small>每组 {cycles*2} 局</small></div></div>
      <fieldset><legend>每组局数</legend><div className="prism-choices">
        {CYCLES.map(n=><button key={n} onClick={()=>setCycles(n)} aria-pressed={cycles===n}>{n*2} 局</button>)}
      </div></fieldset>
      <fieldset><legend>统一 AI 策略</legend><div className="prism-choices">
        {STYLES.map(s=><button key={s} onClick={()=>setStyle(s)} aria-pressed={style===s}>{s}</button>)}
      </div></fieldset>
      <button className="prism-switch" role="switch" aria-checked={trained&&!!lessons.length} disabled={!lessons.length} onClick={()=>setTrained(!trained)}>
        <span>应用我的指导<small>{lessons.length?'所有队伍共享最近 '+Math.min(180,lessons.length)+' 条指导':'纠正 AI 行动后即可应用'}</small></span><i/>
      </button>
      <label className="lg-seed">起始种子
        <input value={seed} inputMode="numeric" aria-invalid={!seedOK} onChange={e=>setSeed(e.target.value.trim())}/>
        <button type="button" className="icon" aria-label="随机起始种子" onClick={e=>{e.preventDefault();setSeed(nextSeed())}}><Dices size={17}/></button>
      </label>
      {!seedOK&&<small className="lg-warning">请输入 0 至 4294967295 的整数。</small>}
      <p className="lg-pair"><ArrowRightLeft size={15}/>两两交手。每两局使用相同起手牌和目标路，各先手一次。</p>
      <button disabled={!valid||!seedOK} className="btn primary prism-launch" onClick={run}><Play size={17}/>开始循环赛</button>
    </section>
  </div>
}

function Results({batch,roster,disabled,watch}:{batch:LeagueBatch;roster:Force[];disabled:boolean;watch:Props['watch']}){
  const [filter,setFilter]=useState<number[]>([])
  const [limit,setLimit]=useState(8)
  const {board,teams,matches,complete}=useMemo(()=>leagueResults(batch,roster),[batch,roster])
  const view=matches.filter(m=>filter.every(i=>m.players.includes(i)))
  const active=(indices:number[])=>filter.length===indices.length&&indices.every(i=>filter.includes(i))
  function select(indices:number[]){
    setFilter(active(indices)?[]:indices)
    setLimit(8)
  }
  return <>
    <div className="lg-layout lg-results">
      <section className="prism-card">
        <div className="prism-section"><h3><Trophy size={18}/>{complete?'最终排名':'当前积分'}</h3><small>胜 3 分 · 平 1 分 · 负 0 分</small></div>
        <div className="lg-line lg-labels"><span>排名 / 牌组</span><span>胜 · 平 · 负</span><span>净胜分</span><span>胜率</span><span>积分</span></div>
        {board.map(t=><button key={t.index} style={teamColor(t.index)} className="lg-line lg-team" aria-pressed={active([t.index])}
          onClick={()=>select([t.index])} title={t.force.label+' · 先手 '+t.first.played+' 局，胜率 '+fmtRate(t.first.wins,t.first.played)+' · 后手 '+t.second.played+' 局，胜率 '+fmtRate(t.second.wins,t.second.played)}>
          <span className="lg-name"><i className={complete&&t.rank===1?'lg-best':''}>{t.played?t.rank:'–'}</i><b className="lg-letter">{team(t.index)}</b>
            <span><b>{t.force.label}</b><small>{t.force.series}</small></span>
          </span>
          <span>{t.wins} · {t.draws} · {t.losses}</span>
          <span>{t.delta>0?'+':''}{t.delta}</span>
          <span>{fmtRate(t.wins,t.played)}</span><strong>{t.points}</strong>
        </button>)}
        <p>积分相同时依次比较净胜分、胜局数。点击队伍筛选回放。</p>
      </section>
      <section className="prism-card">
        <div className="prism-section"><h3><LayoutGrid size={17}/>对阵表</h3><small>行对列的胜率</small></div>
        <div className="lg-matrix" style={{gridTemplateColumns:'22px repeat('+teams.length+', minmax(0, 1fr))'}}>
          <span/>{teams.map(t=><b key={t.index} style={teamColor(t.index)}>{team(t.index)}</b>)}
          {teams.map(t=><div key={t.index}>
            <b style={teamColor(t.index)}>{team(t.index)}</b>
            {teams.map(o=>{
              const s=t.versus.get(o.index),indexes=[t.index,o.index]
              const label=team(t.index)+' 对 '+team(o.index)
              if(!s)return <span key={o.index}>{o===t?'·':'—'}</span>
              const summary=label+'，'+s.wins+' 胜 '+s.draws+' 平 '+s.losses+' 负'
              return <button key={o.index} title={summary} aria-label={summary} aria-pressed={active(indexes)}
                data-edge={Math.sign(s.wins-s.losses)} onClick={()=>select(indexes)}>{Math.round(s.wins/s.played*100)}%</button>
            })}
          </div>)}
        </div>
        <p>选择格子查看双方对局。平局计入总局数，短赛程的胜率波动较大。</p>
      </section>
    </div>
    <section className="prism-card lg-games">
      <div className="prism-section"><h3>逐局复盘 <small>{filter.length?filter.map(team).join(' 对 ')+' · ':''}{view.length} 局</small></h3>
        {!!filter.length&&<button className="prism-text" onClick={()=>select([])}>显示全部 <X size={14}/></button>}</div>
      {!view.length&&<p>暂无已完成的对局。</p>}
      {view.slice(0,limit).map(({game:g,players})=><button key={g.id} disabled={disabled} className="lg-game" onClick={()=>watch(g)}
        aria-label={'复盘 '+g.setup.sides.map(f=>f.label).join(' 对 ')+'，比分 '+g.score.join(' 比 ')}>
        <small>{team(players[g.setup.first])} 先手 · 种子 {g.setup.seed}</small>
        <span style={teamColor(players[0])}><b>{team(players[0])}</b> {g.setup.sides[0].label}</span>
        <strong>{g.score.join(' ∶ ')}</strong>
        <span style={teamColor(players[1])}><b>{team(players[1])}</b> {g.setup.sides[1].label}</span>
        <i><Play size={13}/>复盘</i>
      </button>)}
      {view.length>limit&&<button className="btn subtle prism-more" onClick={()=>setLimit(limit+16)}>显示更多 · 剩余 {view.length-limit} 局</button>}
      {disabled&&<p>赛程结束或停止后可打开复盘。</p>}
    </section>
  </>
}

// Arena unmounts this view while showing a replay. Only remember its batch ID
// for the return trip. Games always come from the parent's record collection.
let lastReplay=''
const noRoster:Force[]=[]

export function League({options,lessons,records,onAdd,watch,busy}:Props){
  const {page,alert}=useApp()
  const groups=useMemo(()=>leagueHistory(records),[records])
  const [selected,select]=useState(()=>groups.find(g=>g.id===lastReplay)?.id??groups[0]?.id??'')
  const [progress,show]=useState<Progress|null>(null)
  const task=useRef<Task|null>(null)
  const schedule=progress?.schedule
  const batch=groups.find(g=>g.id===selected)??(schedule?{id:schedule.id,plan:schedule,date:Date.now(),games:[]}:null)
  const setup=batch?.games[0]?.setup??schedule?.fixtures[0].setups[0]
  const planned=batch?.plan?.goal
  const total=batch?.games.length??0
  function pause(value:boolean){
    const current=task.current
    if(!current||current.stop)return
    current.paused=value
    show(p=>p&&{...p,paused:value})
    if(!value)current.wake?.()
  }
  function stop(){
    const current=task.current
    if(!current)return
    current.stop=true
    show(p=>p&&{...p,stopping:true})
    current.wake?.()
  }
  useEffect(()=>{
    if(page!=='arena')pause(true)
  },[page])
  useEffect(()=>()=>{
    const current=task.current
    if(current){
      task.current=null
      current.stop=true
      current.wake?.()
      busy(false)
    }
  },[])
  async function start(s:LeagueSchedule){
    if(task.current)return
    const job:Task={paused:false,stop:false}
    task.current=job
    busy(true)
    select(s.id)
    show({schedule:s,done:0,paused:false,stopping:false})
    const examples=lessons.slice(0,180)
    let done=0
    try{
      for(const fixture of s.fixtures){
        // Yield to painting and the pause/stop controls between matched pairs.
        await new Promise<void>(resolve=>setTimeout(resolve,35))
        while(job.paused&&!job.stop)await new Promise<void>(resolve=>{job.wake=resolve})
        if(job.stop)break
        const pair=playFixture(fixture,examples,makeID)
        await onAdd([pair[1],pair[0]])
        done+=2
        if(job.stop)break
        show(p=>p&&{...p,done})
      }
    }catch{
      job.stop=true
      if(job===task.current)alert('循环赛中断，请检查已完成的记录')
    }finally{
      if(job===task.current){
        task.current=null
        show(null)
        busy(false)
        if(!done)select('')
      }
    }
  }
  function openGame(game:RecordGame){
    lastReplay=selected
    watch(game)
  }
  const next=schedule?.fixtures[(progress?.done??0)/2]
  return <div className="league">
    <div className="lg-head">
      <div><h2><Trophy size={21}/>AI 循环赛</h2>
        <p>使用棱镜战线原创三路练习规则。成绩仅供比较模拟表现，不能视为官方对战胜率。</p>
      </div>
      {!!groups.length&&<div className="lg-tools">
        <label className="lg-select">
          <History size={16}/>
          <select aria-label="循环赛批次" disabled={!!progress} value={batch?.id??''} onChange={e=>select(e.target.value)}>
            <option value="">选择历史赛程</option>
            {groups.map(g=><option key={g.id} value={g.id}>
              {stamp(g.date)} · {g.plan?g.plan.size+' 队 · ':''}{g.games.length}{g.plan&&g.plan.goal!==g.games.length?'/'+g.plan.goal:''} 局 · {g.id.slice(-4)}
            </option>)}
          </select><ChevronDown size={15}/>
        </label>
        {batch&&<button className="btn subtle" disabled={!!progress} onClick={()=>select('')}><Plus size={16}/>新建</button>}
      </div>}
    </div>
    <div hidden={!!batch}><SetupForm {...{options,lessons,start}}/></div>
    {batch&&<>
      <section className="prism-card lg-status">
        <div className="lg-running">
          <div><b role="status">{progress?(progress.stopping?'正在停止':progress.paused?'已暂停':'正在对弈'):
              planned===total?'赛程完成':planned?'记录不完整':'历史赛程'} · {total}{planned?' / '+planned:''} 局</b>
            <small>{progress&&next?team(next.teams[0])+' 对 '+team(next.teams[1])+' · ':stamp(batch.date)+' · '}
              {setup?.styles[0]}策略 · {setup?.trained?'应用指导':'未用指导'}{batch.plan?' · 起始种子 '+batch.plan.seed:''}</small>
          </div>
          {progress?<div>
            <button className="btn subtle" disabled={progress.stopping} onClick={()=>pause(!progress.paused)}>
              {progress.paused?<><Play size={15}/>继续</>:<><Pause size={15}/>暂停</>}
            </button>
            <button className="btn danger" disabled={progress.stopping} onClick={stop}><Square size={14}/>停止</button>
          </div>:planned===total&&<Check size={20}/>}
        </div>
        {progress&&<progress aria-label="循环赛进度" value={total} max={planned}/>}
        {!progress&&!!planned&&planned!==total&&<small className="lg-warning">赛程提前停止或部分记录已删除，仅统计保留的对局。</small>}
      </section>
      <Results key={batch.id} batch={batch} roster={schedule?.forces??noRoster} disabled={!!progress} watch={openGame}/>
    </>}
  </div>
}
