import {useMemo,useState} from 'react'
import {ArrowRight,ChevronDown,GitFork,MapPin,Undo2} from 'lucide-react'
import {
  SITES,actionKey,apply,describe,reconstruct,resultOf,scores,
  type Action,type Pair,type RecordGame,type Side,type Step,
} from './battle.ts'
import type {Lesson} from './coach.ts'
import {effectName,effectText} from './battleFx.ts'
import {EffectTargets,StepEffects} from './BattleEffects.tsx'
import {alternatives,compareDecision} from './decisionLab.ts'
import {PlayReview,TeachReview} from './PlayReview.tsx'
import {LessonReview} from './LessonReview.tsx'
import './decisionLab.css'

type Props={game:RecordGame;pos:number;lessons:Lesson[];learn:(l:Lesson)=>void;onFork:(steps:Step[])=>void}
type Comparison=ReturnType<typeof compareDecision>
const signed=(n:number)=>n>0?'+'+n:String(n)
const noScore='平手'
const scoreText=(p:Pair<number>)=>p.join(' ∶ ')
function outcome(p:Pair<number>,names:Pair<string>){
  const winner=resultOf(p)
  return winner===-1?'平局':names[winner]+'胜'
}

function RoundComparison({data,names}:{data:Comparison;names:Pair<string>}){
  const {turning,actor,rounds,delta}=data
  const owner=(seat:Side|null)=>seat===null?noScore:names[seat]
  return <div className="dl-results">
    <div className="dl-scores" aria-live="polite">
      {[data.base,data.variant].map(({score},i)=><div key={i}>
        <span>{i?'改走推演':'原走法推演'}</span>
        <strong>{scoreText(score)}</strong>
        <small>{outcome(score,names)}</small>
      </div>)}
    </div>
    <div className="dl-gain">
      <span>{names[actor]}的终局净分{delta===0?'不变':delta>0?'增加':'减少'}{!!delta&&' '+Math.abs(delta)+' 分'}</span>
      <small>仅比较两条推演分支</small>
    </div>
    <table aria-label="两种走法的单轮得分对比">
      <thead><tr><th>轮次</th><th>原走法</th><th>改走</th><th>{names[actor]}净分变化</th></tr></thead>
      <tbody>{rounds.map(r=><tr key={r.round} className={turning?.round===r.round?'dl-peak':''}>
        <th scope="row">{r.round}</th>
        <td>{scoreText(r.before)}</td><td>{scoreText(r.after)}</td>
        <td className={r.delta>0?'dl-positive':r.delta<0?'dl-negative':''}>{signed(r.delta)}</td>
      </tr>)}</tbody>
    </table>
    {turning?<p className="dl-turn">
      <MapPin size={15}/><span><b>第 {turning.round} 轮</b> 的单轮净分变化最大。{turning.shifts.map(s=>
        SITES[s.lane]+'（'+s.points+' 分）从'+owner(s.from)+'变为'+owner(s.to)
      ).join('，')}。</span>
    </p>:<p>两种走法每轮的净分都相同。</p>}
  </div>
}

export function DecisionLab({game,pos,lessons,onFork,learn}:Props){
  const {steps,setup}=game
  const names:Pair<string>=setup.mode==='play'?['你','AI']:['A 方','B 方']
  const [pin,setPin]=useState<{index:number;choice?:string}|null>(null)
  const frames=useMemo(()=>reconstruct(setup,steps),[setup,steps])
  const index=Math.min(steps.length-1,pin?.index??Math.max(pos-1,0))
  const board=frames[index].board
  const actor=board.turn
  const original=steps[index]
  const options=alternatives(setup,board,original)
  const variant=options.find(a=>actionKey(a)===pin?.choice)??options[0]
  const choice=variant&&actionKey(variant)
  const data=useMemo(()=>variant?compareDecision(game,index,variant,lessons):null,
    [game,index,choice,lessons])
  const unit=variant&&variant.token>=0?setup.sides[actor].tokens[variant.token]:null
  // A completed replay can resolve a proposed move on the original piles,
  // just as the existing two-branch simulation does. Never feed this to AI.
  const variantEffects=unit?.fx?.length?apply(setup,board,variant).effects:undefined
  const action=(seat:Side,a:Action)=>a.token===-1?'停手 · 结束本轮':describe(setup,seat,a)
  const chooseStep=(step:number)=>setPin({index:step})
  const firstChange=steps.findIndex((a,i)=>alternatives(setup,frames[i].board,a).length>0)

  return <section className="prism-card decision-lab" aria-label="复盘分支对比">
    <header>
      <h3><GitFork size={17}/>复盘分支对比</h3>
      <div><span>实际记录</span><b>{scoreText(game.score)}</b>{outcome(game.score,names)}</div>
    </header>
    <div className="dl-setup">
      <p>从这一步起，双方均由标准 AI 续走。两条分支从同一局面出发，沿用原始牌序，抽牌可能随行动改变。</p>
      <small>比分顺序　{names[0]}（{setup.styles[0]}）∶ {names[1]}（{setup.styles[1]}）</small>
    </div>
    <PlayReview key={index} setup={setup} board={board} step={original} variant={variant} index={index} events={frames[index+1].effects}
      choose={a=>setPin({index,choice:actionKey(a)})}/>
    <LessonReview {...{setup,frames,steps,index,lessons}} pin={(index,a)=>setPin({index,choice:a&&actionKey(a)})}/>
    <div className="dl-grid">
      <div className="dl-inputs">
        <div className="dl-controls">
          <label className="dl-pick">
            <span>原走法</span>
            <select aria-label="选择复盘步骤" value={index} onChange={e=>chooseStep(Number(e.target.value))}>
              {steps.map((a,i)=>{
                const {turn,round}=frames[i].board
                return <option key={i} value={i}>第 {i+1} 步 · 第 {round} 轮 · {names[turn]} · {action(turn,a)}</option>
              })}
            </select>
            <ChevronDown size={16}/>
          </label>
          {pin&&<button className="prism-text" onClick={()=>setPin(null)}><Undo2 size={14}/>跟随回放</button>}
        </div>
        <div className="dl-situation">
          <span>行动前 {scoreText(scores(board))}</span>
          <span>{names[actor]}剩余 {board.state[actor].energy} 能量</span>
          <span>{SITES[board.focus]}值 2 分</span>
        </div>
        {data?<><label className="dl-pick">
          <span>改走其他行动</span>
          <select aria-label="选择替代行动" value={choice} onChange={e=>setPin({index,choice:e.target.value})}>
            {options.map(a=><option key={actionKey(a)} value={actionKey(a)}>
              {action(actor,a)}{a.token!==-1&&' · '+setup.sides[actor].tokens[a.token].cost+' 能量'}
            </option>)}
          </select>
          <ChevronDown size={16}/>
        </label>
        {unit?<><p className="dl-unit"><b>{effectName(unit)} · {unit.power} 战力</b>{effectText(unit)}</p>
          <EffectTargets key={index+'-'+unit.key} unit={unit} force={setup.sides[actor]} owner={board.state[actor]}/>
          <StepEffects show={setup.sides[actor]} events={variantEffects} label="改走这一步的结算"/></>
          :<p className="dl-unit">保留手牌，放弃本轮剩余行动。</p>}
        <small className="dl-notice">{data.lessonCount?'仅参考开局前已有的 '+data.lessonCount+' 条指导。':'两条分支均使用基础策略。'}本次推演不写入指导记录，也不改动原局。</small>
        </>:<div className="dl-idle">
          <p>这一步只能停手，请选择其他步骤。</p>
          {firstChange!==-1&&<button className="prism-text" onClick={()=>chooseStep(firstChange)}>跳到第 {firstChange+1} 步<ArrowRight size={14}/></button>}
        </div>}
      </div>
      {data&&<RoundComparison data={data} names={names}/>}
      {data&&<div className="dl-action">
        <TeachReview key={index+'-'+choice} setup={setup} board={board} step={original} variant={variant} learn={learn} lessons={lessons}/>
        {data.variant.terminal?<p>改走后已到终局。选择更早的一步可继续实操。</p>:
          <button className="btn primary" onClick={()=>onFork(data.fork)}>从改走后继续实操<ArrowRight size={16}/></button>}
      </div>}
    </div>
  </section>
}
