import {useMemo} from 'react'
import {ArrowRightLeft} from 'lucide-react'
import {pairSummary} from './paired.ts'
import type {RecordGame} from './battle.ts'
import './pairReport.css'

export function PairReport({games,watch}:{games:RecordGame[];watch:(g:RecordGame,at?:number)=>void}){
  const data=useMemo(()=>pairSummary(games),[games])
  if(!data)return null
  const {a,tie,b,size,mean,ignored,top,bottom,flips}=data
  const s=games[0].setup
  const signed=(n:number)=>n>0?'+'+n.toFixed(2):n.toFixed(2)
  return <section className="pair-report">
    <div><h3><ArrowRightLeft size={16}/>交换先手后的对比</h3><span>{s.thinking?'深思':'标准'} · {size} 组完整对照</span></div>
    <p>A　{s.sides[0].label}（{s.styles[0]}）　对　B　{s.sides[1].label}（{s.styles[1]}）</p>
    {size>0&&<>
      <div className="pr-pairs">
        <span>A 占优<b>{a} 组</b></span><span>持平<b>{tie} 组</b></span>
        <span>B 占优<b>{b} 组</b></span><span>A 场均净分<b>{signed(mean!)}</b></span>
      </div>
      <p>每组两局使用相同起手，按合计得分判断占优。交换先手后胜负反转 {flips} 组。{size<10?'样本少，先看具体走法。':''}</p>
      <details><summary>回看 A 方净分最高与最低的对照组</summary>
        {[top,...(top!==bottom?[bottom]:[])].map((row,i)=>row&&<div className="pr-pair" key={i}>
          <span>{size===1?'本组':i?'最低':'最高'} · 种子 {row.first.setup.seed}</span>
          {[row.first,row.second].map(g=><button className="prism-text" key={g.id} onClick={()=>watch(g)}>{g.setup.first?'B':'A'} 先手 · {g.score.join(' ∶ ')} ↗</button>)}
        </div>)}
      </details>
    </>}
    {!!ignored&&<p>筛选结果中 {ignored} 局缺少唯一可配对的另一局，未计入以上指标。</p>}
  </section>
}
