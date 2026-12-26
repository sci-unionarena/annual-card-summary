import {other,lanes,seats,reconstruct,ROUNDS,RULE,toForce,type Decision,type Force,type RecordGame,type Side,type Skill} from './battle.ts'
import {validate,type Catalog,type Deck} from './cards.ts'

// New snapshots retain the construction format and selected printings too.
// Earlier records still carry their full card counts and simulated units.
type DeckSnapshot=Force & {original?:Pick<Deck,'art'|'format'>}
export function rememberForce(db:Catalog,deck:Deck):DeckSnapshot{
  return {...toForce(db,deck),original:{format:deck.format,art:{...deck.art}}}
}

// Use the entire normalized composition for grouping, not just the display
// name, a short digest, the saved-deck ID, the order of its cards, or its art.
// Canonical trait membership preserves equivalent local tag renumberings.
function signature(f:Force){
  const quantities=Object.keys(f.recipe).sort().map(key=>[key,f.recipe[key]])
  const tokens=f.tokens.slice().sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)
  const membership=new Map<number,string[]>()
  for(const t of tokens)for(const i of t.tags){
    if(!membership.has(i))membership.set(i,[])
    membership.get(i)!.push(t.key)
  }
  return JSON.stringify([f.origin,quantities,tokens.map(t=>[t.key,t.count,t.color,t.cost,t.power,t.skill]),
    Array.from(membership.values(),names=>JSON.stringify(names)).sort()])
}
export function recoverDeck(db:Catalog,f:DeckSnapshot):{deck:Deck|null;status:string}{
  if(!db.titles.has(f.origin))return {deck:null,status:'缺少「'+f.series+'」卡池。请先重新导入原全卡表，再载入构筑。'}
  const missing=Object.keys(f.recipe).filter(id=>!db.byId.has(id))
  if(missing.length)return {deck:null,status:'缺少 '+missing.length+' 种卡牌，如 '+missing[0]+'。请先恢复对应的作品卡池。'}
  if(f.tokens.some(c=>f.recipe[c.key]!==c.count))return {deck:null,status:'快照中的卡号和实际参战数量不一致，无法还原。'}
  const d:Deck={series:f.origin,name:f.label,cards:{...f.recipe},format:f.original?.format??'asia',art:{...f.original?.art}}
  const problems=validate(db,d,true)
  if(problems.length)return {deck:null,status:'构筑校验未通过。'+problems[0]+(f.original?'':'。旧记录按亚洲限卡规则核对。')}
  if(signature(f)!==signature(toForce(db,d))){
    if(signature(f)===signature(toForce(db,d,true)))return {deck:d,status:'已按历史快照还原数量。新对局会使用当前卡文的技能映射，原回放保留旧规则。'}
    return {deck:null,status:'当前卡池与战斗快照中的单位映射不同。请检查是否导入了原版卡表。'}
  }
  return {deck:d,status:f.original?'沿用最近一次出场的卡组名、卡牌版本和构筑规则。':'早期记录按卡号与数量还原，使用亚洲限卡规则和默认版本。'}
}
const tally=()=>({n:0,wins:0,draws:0,scored:0,against:0})
type Count=ReturnType<typeof tally>
function score(row:Count,ours:number,theirs:number){
  row.n++
  row.scored+=ours
  row.against+=theirs
  if(ours>theirs)row.wins++
  else if(ours===theirs)row.draws++
}
function empty(f:DeckSnapshot){
  return {
    force:f,names:new Set([f.label]),opponents:new Set<string>(),styles:new Set<string>(),seeds:new Set<number>(),
    overall:tally(),leading:tally(),following:tally(),bonus:tally(),mirrors:0,
    rounds:Array.from({length:ROUNDS},tally),lanes:lanes.map(()=>({...tally(),targets:0})),
    basedOn:{human:0,hint:0,ai:0,coach:0} as Record<Decision,number>,passed:0,stalled:0,early:0,played:0,
    applied:0,spent:0,human:0,skills:new Map<Skill,number>(),
    unitUses:new Map(f.tokens.map(v=>[v.key,{token:v,plays:0,openings:0}])),
    sample:null as null|{game:RecordGame;position:number;round:number;delta:number;side:Side},
  }
}
export type SnapshotStats=ReturnType<typeof empty>
export function analyzeGames(games:RecordGame[]){
  const sets=new Map<string,SnapshotStats>()
  let skipped=0
  for(const game of games){
    const {setup,steps,score:final}=game
    let frames,keys
    try{
      if(setup.v!==RULE||steps.length>ROUNDS*4)throw Error()
      keys=setup.sides.map(signature)
      frames=reconstruct(setup,steps)
      const end=frames.at(-1)!.board
      if(!end.over||seats.some(i=>end.state[i].score!==final[i]))throw Error()
    }catch{skipped++;continue}
    for(const i of seats){
      if(!sets.has(keys[i]))sets.set(keys[i],empty(setup.sides[i]))
    }
    const actors=keys.map(k=>sets.get(k)!)
    for(const i of seats){
      const d=actors[i],j=other(i)
      d.names.add(setup.sides[i].label)
      d.opponents.add(keys[j])
      d.styles.add(setup.mode==='play'&&i===0?'玩家':setup.styles[i]+(setup.thinking?' · 深思':''))
      d.seeds.add(setup.seed)
      if(setup.mode==='play'&&i===0)d.human++
      if(keys[i]===keys[j]&&i===0)d.mirrors++
      score(d.overall,final[i],final[j])
      score(setup.first===i?d.leading:d.following,final[i],final[j])
      for(const index of frames[0].board.state[i].hand){
        const t=setup.sides[i].tokens[index]
        d.unitUses.get(t.key)!.openings++
      }
    }
    let roundStart=0
    for(let k=0;k<steps.length;k++){
      const m=steps[k],board=frames[k].board,{turn}=board,p=board.state[turn]
      const d=actors[turn],tokens=setup.sides[turn].tokens
      d.basedOn[m.by]++
      if(m.trained)d.applied++
      if(m.token<0){
        d.passed++
        if(!p.hand.some(index=>tokens[index].cost<=p.energy)){
          d.stalled++
          if(board.round<=2)d.early++
        }
      }else{
        const t=tokens[m.token]
        d.played++
        d.spent+=t.cost
        d.unitUses.get(t.key)!.plays++
        d.skills.set(t.skill,(d.skills.get(t.skill)??0)+1)
        d.lanes[m.lane].targets++
      }
      const result=frames[k+1].result
      if(!result)continue
      const {focus,round,award,power}=result
      for(const i of seats){
        const target=actors[i],j=other(i)
        score(target.rounds[round-1],award[i],award[j])
        for(const lane of lanes){
          const unit=lane===focus?2:1
          const diff=power[i][lane]-power[j][lane]
          const own=diff>0?unit:0,opp=diff<0?unit:0
          score(target.lanes[lane],own,opp)
          if(unit===2)score(target.bonus,own,opp)
        }
        const delta=award[i]-award[j]
        if(delta<0&&(!target.sample||delta<target.sample.delta))target.sample={game,position:roundStart,round,delta,side:i}
      }
      roundStart=k+1
    }
  }
  const rows=[...sets.values()].sort((a,b)=>b.overall.n-a.overall.n)
  return {rows,skipped}
}

export const fmtRate=(value:number,total:number)=>total===0?'—':(100*value/total).toFixed(1).replace(/\.0$/,'')+'%'
export const mean=(points:number,count:number)=>count?(points/count).toFixed(2):'—'
export const byUsage=(r:SnapshotStats)=>[...r.skills].sort((a,b)=>b[1]-a[1])
export function suggestions(r:SnapshotStats){
  const {leading:x,following:y,overall:t,bonus,rounds,early}=r
  const insights:string[]=[]
  if(!x.n||!y.n)insights.push('只测到了'+(x.n?'先手':'后手')+'。用相同对手和卡组再跑成对测试，观察换边后的表现。')
  else if(Math.min(x.n,y.n)>=5&&Math.abs(x.wins/x.n-y.wins/y.n)>=.2){
    const lead=x.wins/x.n>y.wins/y.n
    insights.push((lead?'后手':'先手')+'胜率低了 '+(Math.abs(x.wins/x.n-y.wins/y.n)*100).toFixed(1)+' 个百分点。保持双方卡组不变，换先后手复测，再决定是否调整。')
  }
  if(early>=.25*t.n)insights.push('前两轮有 '+early+' 次因手牌费用过高而停手。试用低费方案，在相同对手下比较这个次数。')
  const weak=rounds.reduce((j,c,i)=>c.scored-c.against<rounds[j].scored-rounds[j].against?i:j,0)
  const gap=rounds[weak].against-rounds[weak].scored
  if(gap>0)insights.push('第 '+(weak+1)+' 轮场均落后 '+mean(gap,t.n)+' 分。'+(weak?'复盘上一轮末尾，看看能否提前布置守备或驻留单位。':'检查起手能量，试试保留第二次行动的费用。'))
  if(bonus.against>bonus.scored)insights.push('2 分路失分比得分多 '+(bonus.against-bonus.scored)+' 分。可用抢攻风格做一组对照，单独比较目标路得分。')
  if(!insights.length)insights.push('尚未发现持续失分的轮次。建议更换对手体系与 AI 风格，检查这套构筑能否保持表现。')
  return insights.slice(0,3)
}
export function caveat(r:SnapshotStats){
  const observations=[
    r.seeds.size<20?'只有 '+r.seeds.size+' 个不同种子，样本较少。':'用了 '+r.seeds.size+' 个不同种子。',
    '同起手换边和反复重试会让结果相关。',
    ...(r.mirrors?['其中 '+r.mirrors+' 局为镜像，双方各计一次出场。']:[]),
    ...(r.opponents.size<2?['只遇到 1 套构筑。']:[]),
    ...(r.styles.size>1?['包含多种操作者或风格。']:[]),
    '平局也计入出场总数。胜率只反映练习规则下的表现。'
  ]
  return observations.join('')
}
export function serializable(r:SnapshotStats){
  return {work:r.force.series,series:r.force.origin,deckNames:[...r.names],recipe:r.force.recipe,settings:r.force.original,
    opponents:r.opponents.size,styles:[...r.styles],seedCount:r.seeds.size,mirrors:r.mirrors,playerAppearances:r.human,
    total:r.overall,first:r.leading,second:r.following,focus:r.bonus,rounds:r.rounds,lanes:r.lanes,
    actionSource:r.basedOn,played:r.played,passed:r.passed,unaffordable:r.stalled,earlyUnaffordable:r.early,
    energySpent:r.spent,followedLesson:r.applied,skillCount:Object.fromEntries(r.skills),units:[...r.unitUses.values()],
    observations:suggestions(r),uncertainty:caveat(r)}
}
