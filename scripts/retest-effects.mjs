// Supplement to verify-effects.mjs. Never change the original plan. Retain
// every original card number, itemize the cost of any experimental trade.
import assert from 'node:assert/strict'
import {writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {plansFor} from '../src/engines.ts'
import {change,limitOf,tally,validate} from '../src/cards.ts'
import {coverLookups,deckLookups,evaluateLookup} from '../src/lookup.ts'
import {evidenceFor} from '../src/evidence.ts'
import {raidRepair} from '../src/raidRepair.ts'
import {targetCopies,labels} from '../src/battleFx.ts'
import {reconstruct} from '../src/battle.ts'
import {rememberForce} from '../src/arenaReport.ts'
import {readBackup,planMerge} from '../src/backup.ts'
import {simulate} from '../src/coach.ts'

function safe(db,before,after){
  if(validate(db,after,true).length||!Object.keys(before.cards).every(k=>after.cards[k]))return false
  if(tally(db,after).producers<tally(db,before).producers)return false
  return deckLookups(db,before).every(({parsed,result})=>{
    if(!parsed.rule||!result)return true
    const next=evaluateLookup(db,after,parsed.rule)
    return next&&next.hits>=result.hits&&next.full.favorable>=result.full.favorable
  })
}
// When the normal same-cost suggestion is missing, allow a different cost
// or color only in the separate experimental roster. Report every trade.
function linkOption(db,p,c){
  const d=p.deck,fix=raidRepair(db,d,c,p)
  if(fix&&safe(db,d,fix.deck))return fix.deck
  let best
  const units=tally(db,d).entries
  const protectedIds=new Set()
  for(const {card} of units){
    const raid=evidenceFor(card)?.raid
    if(raid){
      protectedIds.add(card.id)
      for(const id of raid.lowerTargets)protectedIds.add(id)
    }
  }
  for(const target of evidenceFor(c).raid.lowerTargets){
    const add=db.byId.get(target)
    if(!add||d.cards[target]||add.kind!=='角色'||add.cost>=c.cost)continue
    for(const {card:remove,qty} of units){
      if(qty===1||remove.kind!=='角色'||p.core.includes(remove)||protectedIds.has(remove.id))continue
      for(const n of [2,1]){
        if(n>=qty||n>limitOf(add,d.format))continue
        const score=20*Number(add.color===remove.color)+7*Number(add.ap===remove.ap)+n*3-
          Math.abs(remove.cost-add.cost)-2*Number(p.members.includes(remove))+Number(remove.trigger===add.trigger)
        if(best&&score<=best.score)continue
        const deck=change(change(d,remove,-n),add,n)
        if(safe(db,d,deck))best={deck,score}
      }
    }
  }
  if(best)return best.deck
  // A safety preference for deck suggestions is not a legality constraint.
  // If no neutral edit exists, minimize and disclose any lost targets.
  let trade
  for(const target of evidenceFor(c).raid.lowerTargets){
    const add=db.byId.get(target)
    if(!add||d.cards[target]||add.kind!=='角色'||add.cost>=c.cost)continue
    for(const {card:remove,qty} of units){
      if(qty<2||remove===c||remove.kind==='AP')continue
      const deck=change(change(d,remove,-1),add,1)
      if(validate(db,deck,true).length)continue
      const loss=losses(db,d,deck)
      const score=-loss.price-8*Number(p.core.includes(remove))-4*Number(protectedIds.has(remove.id))
        -4*Number(remove.color!==add.color)-2*Number(remove.kind!=='角色')-Math.abs(remove.cost-add.cost)
      if(!trade||score>trade.score)trade={deck,score}
    }
  }
  return trade?.deck
}
function losses(db,before,after){
  const notes=[]
  const delta=tally(db,after).producers-tally(db,before).producers
  let price=0
  if(delta<0){notes.push('零费产能 '+delta);price+=200*-delta}
  const pct=n=>(100*n).toFixed(2)+'%'
  for(const {parsed,result} of deckLookups(db,before)){
    if(!parsed.rule||!result)continue
    const next=evaluateLookup(db,after,parsed.rule)
    if(next.hits<result.hits||next.full.favorable<result.full.favorable){
      notes.push(parsed.rule.source.id+' 目标 '+result.hits+'→'+next.hits+'，取满 '+pct(result.full.ratio)+'→'+pct(next.full.ratio))
      price+=10+100*(result.full.ratio-next.full.ratio)+(next.hits===0?200:0)
    }
  }
  for(const {card} of tally(db,before).entries){
    const r=evidenceFor(card).raid
    if(!r)continue
    const count=d=>r.lowerTargets.reduce((n,k)=>n+(d.cards[k]||0),0)
    const old=count(before),now=count(after)
    if(now<old){notes.push(card.id+' 底座 '+old+'→'+now);price+=now?4:200}
  }
  return {price,note:notes.join('。')||'原有目标和零费产能无减少'}
}
function delta(before,after){
  return [...new Set([...Object.keys(before.cards),...Object.keys(after.cards)])].flatMap(key=>{
    const a=before.cards[key]??0,b=after.cards[key]??0
    return a===b?[]:[key+' '+a+'→'+b]
  }).join('、')||'维持原配'
}
export function retest(db,dir,details,csv){
  const pairs=128,filename='卡效专项回放.json'
  const template=JSON.parse(readFileSync(join(dir,'体验战绩.json'),'utf8'))
  const sample={...template,matches:[],lessons:[],scratch:[]}
  const table=[['构筑编号','发动卡','动作','原组目标','复测目标','本次调整','总费用变化','其他颜色张数变化','复测局数','判定次数','生效次数','首次生效种子','先手','步骤','实测结果','备注','其他构筑影响','固定起始种子']]
  const plans=new Map()
  for(const w of db.works)for(const p of plansFor(db,w,'asia')){
    if(p.deck)plans.set(w.id+'-'+String(plans.size+1).padStart(3,'0'),p)
  }
  let tested=0,activated=0,changed=0,total=0
  for(const d of [...details.values()].filter(x=>x.played&&!x.hits).sort((a,b)=>(a.id+a.key).localeCompare(b.id+b.key,'en'))){
    const {id,key,op,copies}=d,p=plans.get(id),before=p.deck,card=db.byId.get(key)
    const base=[id,key,labels[op],copies]
    const edited=copies?before:op==='link'?linkOption(db,p,card):coverLookups(db,before,p.core,p.members)?.deck
    if(!edited){
      const reason=op==='link'&&!evidenceFor(card).raid.lowerTargets.length?'全作品没有更低费用的匹配底座':'未找到能保留原卡号的合法调整'
      table.push([...base,0,'维持原配',0,0,0,0,0,'','','','',reason,'无调整','']);continue
    }
    assert(!validate(db,edited,true).length&&Object.keys(before.cards).every(k=>edited.cards[k]))
    const loss=losses(db,before,edited)
    const trial=rememberForce(db,{...edited,name:(id+' '+key+' · 复测').slice(0,40)})
    const after=targetCopies(trial.tokens.find(t=>t.key===key),trial.tokens,op)
    assert(after>0)
    const opponent=rememberForce(db,{...before,name:(id+' · 原配').slice(0,40)})
    const sum=(deck,f)=>tally(db,deck).entries.reduce((v,x)=>v+f(x.card)*x.qty,0)
    const fee=c=>c.cost,other=c=>Number(c.color!==card.color&&c.color!=='全')
    const cost=sum(edited,fee)-sum(before,fee),colors=sum(edited,other)-sum(before,other)
    const pairName='fx-retest-'+id+'-'+key
    const start=120000+tested*pairs
    let checks=0,hits=0,example
    for(let r=0;r<pairs;r++){
      const seed=start+r,pair=[]
      let marker
      for(const first of [0,1]){
        const setup={v:1,seed,first,styles:['均衡','均衡'],trained:false,mode:'auto',sides:[opponent,trial],batch:pairName}
        const game=simulate(setup,pairName+'-'+seed+'-'+first,[],template.created+(seed*2+first)*1000)
        const frames=reconstruct(setup,game.steps)
        for(const [i,step] of game.steps.entries()){
          if(frames[i].board.turn!==1||trial.tokens[step.token]?.key!==key)continue
          const event=frames[i+1].effects.find(x=>x.op===op)
          checks++
          if(event.amount){
            hits++
            marker??=[seed,first?'B':'A',i+1,event.text]
          }
        }
        pair.push(game);total++
      }
      if(!example&&marker){
        example=marker
        sample.matches.push(...pair)
      }
    }
    tested++
    if(edited!==before)changed++
    if(hits)activated++
    table.push([...base,after,delta(before,edited),cost,colors,2*pairs,checks,hits,...(example??['','','','']),
      !hits?'本批没有命中':!copies?'B 方使用调整版，回放只选首次命中及配对局':'未改牌，B 方换种子复测',loss.note,start])
  }
  const text=JSON.stringify(sample)
  const read=readBackup(text,db)
  assert.equal(read.matches.length,activated*2)
  assert.equal(planMerge(read,read).extra,0)
  writeFileSync(join(dir,filename),text)
  csv('卡效专项复测.csv',table)
  return '专项复测另计。'+tested+' 项各跑 '+pairs+' 对，共 '+total+' 局，'+changed+' 项调整牌表，'+activated+' 项至少生效一次。专项回放仅保留首次生效及其换先手配对，共 '+sample.matches.length+' 局。按效果筛选，不能用来估计胜率。'
}
