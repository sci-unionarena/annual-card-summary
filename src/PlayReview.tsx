import {useState} from 'react'
import {ArrowRight,BookOpenCheck,Check,GraduationCap} from 'lucide-react'
import {db} from './state.tsx'
import {displayId} from './cards.ts'
import {evidenceFor,rawText} from './evidence.ts'
import {actionKey,describe,practiceSignal,sameAction,type Board,type Action,type Step,type Setup,type Token,type Frame} from './battle.ts'
import {effectName,effectText} from './battleFx.ts'
import {EffectTargets,StepEffects} from './BattleEffects.tsx'
import {lesson,stateKey,type Lesson} from './policy.ts'
import {reviewStep} from './decisionReview.ts'
import './playReview.css'

const signed=(n:number)=>n>0?'+'+n:String(n)
const playedBy={human:'自主出牌',coach:'玩家纠正',hint:'采纳建议',ai:'AI 决定'}
function Source({token,setup,board}:{token:Token;setup:Setup;board:Board}){
  const c=db.byId.get(token.key)
  const src=c&&evidenceFor(c),signal=c&&practiceSignal(c)
  const code=c?displayId(c):token.key
  const raw=rawText(src?.detail.effect||c?.effect||'')
  return <details className="dr-source">
    <summary><BookOpenCheck size={15}/>{code} · {effectName(token)}的映射依据</summary>
    <p>当局结算说明　{effectText(token)}</p>
    <EffectTargets unit={token} force={setup.sides[board.turn]} owner={board.state[board.turn]}/>
    {c?<>{!token.fx?.length&&<p>基础技能参考　{signal?.skill===token.skill?signal.reason:'类型、关键词、触发或基础参数'}</p>}
      {src?.body&&<p>时机　{src.body.timings.join('、')||'未标明'}　条件　{src.body.conditions.join('、')||'未提取'}　代价　{src.body.costs.join('、')||'未提取'}</p>}
      <p>当前卡库正文　{raw||(src||c.reviewed?'无':'暂无原文')}</p>
      <small>核对时以当局快照为准。卡文动作只采用可识别片段，原文的其他条件和代价供查阅。</small>
    </>:<p>原卡池已移除，保留对局时的技能快照。</p>}
  </details>
}
type Props={setup:Setup;board:Board;step:Step;variant?:Action;choose:(a:Action)=>void;index:number;events?:Frame['effects']}
export function PlayReview({setup,board,step,variant,choose,index,events}:Props){
  const {log,saved,candidates,actual}=reviewStep(setup,board,step)
  const t=board.turn
  const view=(a:Action)=>describe(setup,t,a)
  const match=sameAction(candidates[0].a,step)
  const unit=setup.sides[t].tokens[step.token]
  return <section className="dr" aria-label="决策依据">
    <div className="dr-title">
      <b>第 {index+1} 步 · {saved?'当时的 AI 推荐':'按当前标准策略重算'}</b>
      <span>{log.strategy==='deep'?'深思':'标准'} · {setup.styles[t]} · {log.count} 个合法选择</span>
    </div>
    {!saved&&<p className="dr-caution">这一步没有可核对的历史推荐。以下按当前标准 AI 重新评估，不使用后续指导。</p>}
    <div className="dr-main">
      <div>
        <strong>{view(candidates[0].a)}</strong>
        <p>{log.reason}</p>
        <div className="dr-fact"><b>{playedBy[step.by]}</b> {match?'与推荐一致':view(step)}　能量 {board.state[t].energy} → {actual.energy}　即时净分 {signed(actual.diff)}</div>
        {step.note&&<p>当时的指导　{step.note}</p>}
        <StepEffects show={setup.sides[t]} events={events} label="原局这一步的结算"/>
        {unit&&<Source token={unit} setup={setup} board={board}/>}
      </div>
      <div>
        <div className="dr-line dr-label"><span>候选 · 可点选改走</span><span>策略分</span><span>即时净分</span></div>
        {candidates.map(({a,same,score,bias,change},i)=><button type="button" key={actionKey(a)} disabled={same}
          aria-pressed={!!variant&&sameAction(a,variant)} className="dr-line dr-option" onClick={()=>choose(a)}>
          <span><b>{i+1}</b>{view(a)}{same?<Check size={14}/>:<ArrowRight size={13}/>}</span>
          <span>{bias===500?'指定':score.toFixed(2)}</span><span>{signed(change)}</span>
        </button>)}
        <small>策略分用于比较本步候选，含指导偏好。即时净分是此刻三路领先分差的变化，后续行动可能改变结果。</small>
      </div>
    </div>
  </section>
}
type TeachProps={setup:Setup;board:Board;step:Step;variant:Action;learn:(l:Lesson)=>void;lessons:Lesson[]}
export function TeachReview({setup,board,step,variant,learn,lessons}:TeachProps){
  const [note,write]=useState('')
  // A correction compares with the original plan. Re-teaching a corrected
  // move can also undo a prior preference by choosing the former plan again.
  const previous=step.proposed&&!sameAction(step.proposed,variant)?step.proposed:step
  const key=stateKey(setup,board)
  const target=variant.token<0?'pass':setup.sides[board.turn].tokens[variant.token].key
  const prior=lessons.slice(0,180).find(l=>l.position===key)
  const saved=prior&&prior.after.id===target&&prior.after.lane===variant.lane
  return <div className="dr-teach">
    <b><GraduationCap size={17}/>让 AI 记住这一步</b>
    <p>下次遇到相同局面时优先选「{describe(setup,board.turn,variant)}」。需开启应用指导记录，原对局保持不变。</p>
    {prior&&<small>{saved?'已记录此选择':'上一条指导为「'+prior.to+'」，保存后优先采用新选择。'}</small>}
    {!saved&&<><input aria-label="复盘指导说明" maxLength={180} value={note} placeholder="可选，记下为什么改走" onChange={e=>write(e.target.value)}/>
      <button type="button" className="btn subtle" onClick={()=>learn(lesson(setup,board,previous,variant,note))}>保存这步指导</button></>}
  </div>
}
