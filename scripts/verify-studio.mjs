// Test exactly the cards used by the local, full-text edition of the studio.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import cards from '../public/data/cards.json' with {type:'json'}
import works from '../public/data/works.json' with {type:'json'}
import {makeCatalog,validate,tally,change} from '../src/cards.ts'
import {evidenceFor,installEvidence} from '../src/evidence.ts'
import {sampleWriter} from './sample-games.mjs'
import {lookupNote} from '../src/lookupNotes.ts'
import {quotaMode} from '../src/lookupQuota.ts'
import {parseLookup,deckLookups,lookupSwap,evaluateLookup} from '../src/lookup.ts'
import {raidRepair} from '../src/raidRepair.ts'
import {cardModel,indexWork} from '../src/model.ts'
import {plansFor} from '../src/engines.ts'
import {verifyTrace} from '../src/decisionReview.ts'
import {unitAccumulator} from '../src/unitReport.ts'
import {lastCardOptions} from '../src/lastCard.ts'
import {exactDraw,exactPanel,printChance} from '../src/exact.ts'
import {solveClosing} from '../src/closingDrill.ts'
import {apply,choices,mappedSkill,other,practiceSignal,reconstruct,scores,toForce} from '../src/battle.ts'
import {rememberForce,recoverDeck} from '../src/arenaReport.ts'
import {scheduleLeague,playFixture,leagueHistory,leagueResults,leagueDeckKey} from '../src/league.ts'
const dir=process.argv[2]||'dist/verification'
mkdirSync(dir,{recursive:true})
const file=readFileSync(new URL('../dist/lab.html',import.meta.url),'utf8')
const body=file.split('id="localText">')[1].split('</script>')[0]
const db=makeCatalog(cards,works)
const total=installEvidence(db,JSON.parse(gunzipSync(Buffer.from(body,'base64'))))
const writer=process.argv.includes('--records')?sampleWriter(db,dir):null
const sources=db.all.filter(c=>c.kind!=='AP')
assert.equal(total,sources.length)
for(const card of sources)assert.equal(cardModel(card).practice.skill,mappedSkill(card),card.id)
const passes=Number(process.argv[3]||1)
assert(Number.isInteger(passes)&&passes>=1&&passes<=4)
const units=unitAccumulator()
let drafts=0,repaired=0,traceCount=0,drills=0,answers=0
const labels=new Map()
const rosterKey=items=>JSON.stringify(items.sort(([a],[b])=>a<b?-1:a>b?1:0))
let opened=0,games=0,steps=0,plans=0,entries=0,fixtures=0
const decks=[],lines=[['构筑编号','作品','作品编号','体系','主色','偏好','零费产能','起手7张至少1张','起手分数','未命中时搁置再抽一次','换牌分数','触发牌','正文动作映射张数','按主卡号的数量']]
const raidSheet=[['构筑编号','作品','体系','突袭卡号','投入','低费底座合计','组内卡号与张数','起手7张同时命中','起手分数','未命中时搁置重抽一次','换牌分数','匹配依据','没有低费底座时的可选调整','调整后起手同时命中','调整后体系牌张数变化']]
let raidHits=0,repairs=0
const lookupSheet=[['构筑编号','作品','体系','发动卡号','发动卡名','查看张数','最多取得','剩余张数','可命中张数','至少一张','命中分数','取满概率','取满分数','匹配卡号','目标原文','减一张','加一张','调整后命中','调整后取满','检索模式','分组卡号']]
const scope=[['作品','作品编号','卡号','卡名','判定','查看张数','最多取得','检索句或分列理由','同作品匹配卡号','原文链接','检索模式','分组卡号']]
const grouping=(rule,items)=>[rule?quotaMode(rule):'',JSON.stringify(rule?.quota?.kind==='each'?
  rule.quota.groups.map(g=>items.filter(g.matches).map(c=>c.id)):[])]
const notes=[['作品','卡号','卡名','分列类型','单卡解读','原文依据','原文链接']]
let found=0,swaps=0
for(const c of sources){
  const parsed=parseLookup(c)
  if(!parsed)continue
  const rule=parsed.rule,w=db.titles.get(c.series)
  const targets=rule?w.cards.filter(rule.matches).map(x=>x.id):[]
  if(rule){
    found++
    assert(targets.length,c.id)
    assert(evidenceFor(c).detail.effect.includes(rule.clause))
  }
  const note=lookupNote(c)
  if(note){
    assert(!rule,'单卡说明与计算规则重复 '+c.id)
    notes.push([w.name,c.id,c.name,note.type,note.text,note.anchor,evidenceFor(c).detail.url])
  }
  scope.push([w.name,c.series,c.id,c.name,rule?'固定条件':'分列',rule?.draw||'',rule?.take||'',rule?.clause||parsed.reason,targets.join(' '),evidenceFor(c).detail.url,...grouping(rule,w.cards)])
}
const blank=[]
const distinct=new Set()
for(const w of db.works){
  const all=plansFor(db,w,'asia').filter(p=>p.deck)
  if(!all.length){blank.push(w.name+'（'+w.cards.length+' 种主卡）');continue}
  opened++
  for(const p of all){
    const d=p.deck
    assert.deepEqual(validate(db,d,true),[])
    const f=rememberForce(db,d)
    for(const token of f.tokens)assert.equal(cardModel(db.byId.get(token.key)).practice.skill,token.skill,token.key)
    assert.deepEqual(recoverDeck(db,f).deck.cards,d.cards)
    assert.deepEqual(recoverDeck(db,toForce(db,d,true)).deck.cards,d.cards)
    const counts=tally(db,d)
    const selected=counts.entries.filter(e=>e.card.kind!=='AP')
    const mapped=selected.filter(e=>practiceSignal(e.card)).reduce((n,e)=>n+e.qty,0)
    assert(selected.every(e=>evidenceFor(e.card)))
    for(const {card} of selected){
      const shorter=change(d,card,-1)
      const alternative=selected.find(x=>x.card!==card).card
      const check={a:[card.id],b:[alternative.id],draw:7,minA:1,minB:1,retry:true}
      const report=lastCardOptions(db,shorter,d,check,p)
      assert(report?.options.length>0)
      drafts++
      for(const option of report.options){
        const next=change(shorter,option.card,1)
        assert.deepEqual(validate(db,next,true),[])
        assert.deepEqual(option.after,exactPanel(db,next,check))
        repaired++
      }
    }
    const once=exactDraw(50,counts.producers,0,7)
    const twice=exactDraw(50,counts.producers,0,7,1,0,true)
    assert(twice.ratio>=once.ratio)
    assert.equal(twice.ratio,exactDraw(50,counts.producers,0,14).ratio)
    const id=w.id+'-'+String(plans+1).padStart(3,'0')
    const identity=rosterKey(f.tokens.map(t=>[t.key,t.count]))
    assert(!labels.has(identity))
    labels.set(identity,id)
    for(const {card,parsed,result} of deckLookups(db,d)){
      if(!parsed.rule)continue
      const rule=parsed.rule
      assert.equal(result.n,49)
      assert(result.full.favorable<=result.one.favorable)
      const tip=lookupSwap(db,d,rule,p.core,p.members)
      if(tip){
        swaps++
        assert.deepEqual(validate(db,tip.deck,true),[])
        assert.equal(tip.result.hits,result.hits+1)
        assert.equal(tip.deck.cards[card.id],d.cards[card.id])
        for(const row of deckLookups(db,d)){
          if(!row.parsed.rule)continue
          const after=evaluateLookup(db,tip.deck,row.parsed.rule)
          assert(after.hits>=row.result.hits)
          assert(after.full.favorable>=row.result.full.favorable)
        }
      }
      lookupSheet.push([id,w.name,p.label,card.id,card.name,rule.draw,rule.take,result.n,result.hits,printChance(result.one),result.one.fraction,printChance(result.full),result.full.fraction,result.targets.map(t=>t.card.id).join(' '),rule.label,tip?.remove.id||'',tip?.add.id||'',tip?printChance(tip.result.one):'',tip?printChance(tip.result.full):'',...grouping(rule,selected.map(s=>s.card))])
    }
    for(const {card,qty} of selected){
      const evidence=evidenceFor(card).raid
      if(!evidence||evidence.status!=='exact')continue
      const link=indexWork(w).groups.get(card)?.find(l=>l.kind==='突袭点名')
      assert(link)
      assert.deepEqual(link.targets.map(t=>t.id).sort(),evidence.lowerTargets.slice().sort())
      const active=link.targets.filter(c=>d.cards[c.id]>0)
      const b=active.reduce((n,c)=>n+d.cards[c.id],0)
      const first=exactDraw(50,qty,b,7,1,1)
      const second=exactDraw(50,qty,b,7,1,1,true)
      const either=exactDraw(50,qty,0,7).favorable+exactDraw(50,b,0,7).favorable-exactDraw(50,qty+b,0,7).favorable
      assert.equal(first.favorable,either)
      assert(second.ratio>=first.ratio&&second.ratio<=2*first.ratio+1e-12)
      if(b)raidHits++
      const fix=b?null:raidRepair(db,d,card,p)
      if(fix){
        repairs++
        assert.deepEqual(validate(db,fix.deck,true),[])
        assert.equal(fix.deck.cards[card.id],qty)
        assert.equal(fix.deck.cards[fix.add.id],fix.qty)
        assert(fix.deck.cards[fix.remove.id]>0)
        assert.deepEqual(tally(db,fix.deck).powers,counts.powers)
        assert(tally(db,fix.deck).producers>=counts.producers)
        assert(!p.core.includes(fix.remove))
      }
      raidSheet.push([id,w.name,p.label,card.id,qty,b,active.map(c=>c.id+' × '+d.cards[c.id]).join('  '),
        printChance(first),first.fraction,printChance(second),second.fraction,evidence.nameResolution?'异体字推断，待确认':'静态点名',
        fix?'减 '+fix.remove.id+' 加 '+fix.add.id+' 各 '+fix.qty+' 张':b?'':'无符合约束的调整',
        fix?printChance(exactDraw(50,qty,fix.qty,7,1,1)):'',fix?.themeDelta??''])
    }
    lines.push([id,w.name,w.id,p.label,p.palette,p.profile,counts.producers,printChance(once),once.fraction,printChance(twice),twice.fraction,counts.triggered,mapped,selected.map(e=>e.card.id+' × '+e.qty).join('  ')])
    plans++
    const key=leagueDeckKey(db,d)
    if(!distinct.has(key)){
      distinct.add(key)
      decks.push(f)
    }
  }
}
const quote=x=>'"'+(typeof x==='string'&&/^[=+\-@\t\r]/.test(String(x))?"'":'')+String(x).replaceAll('"','""')+'"'
writeFileSync(join(dir,'方案与起手概率.csv'),'\ufeff'+lines.map(row=>row.map(quote).join(',')).join('\r\n'))
writeFileSync(join(dir,'突袭与低费底座.csv'),'\ufeff'+raidSheet.map(row=>row.map(quote).join(',')).join('\r\n'))
for(const [name,table] of [['检索命中率',lookupSheet],['检索卡文判定',scope],['分支与特殊卡效',notes]]){
  writeFileSync(join(dir,name+'.csv'),'\ufeff'+table.map(row=>row.map(quote).join(',')).join('\r\n'))
}
if(process.argv.includes('--lists-only'))process.exit(0)
assert(decks.length>=2)
const shifts=[1,37,86,139].slice(0,passes)
assert(shifts.at(-1)*2<decks.length)
for(const [pass,offset] of shifts.entries())for(let i=0;i<decks.length;i++){
  const roster=[decks[i],decks[(i+offset)%decks.length]]
  const schedule=scheduleLeague(roster,{seed:8192+4*(pass*decks.length+i),cycles:4,style:'均衡',trained:false,id:'fxcheck'+pass+'-'+i})
  const samples=[]
  for(const fixture of schedule.fixtures){
    const pair=playFixture(fixture,[],()=>String(entries++))
    assert.equal(pair[0].setup.seed,pair[1].setup.seed)
    assert.notEqual(pair[0].setup.first,pair[1].setup.first)
    fixtures++
    for(const g of pair){
      const frames=reconstruct(g.setup,g.steps)
      const last=frames.at(-1).board
      for(const [index,step] of g.steps.entries()){
        assert(step.trace&&verifyTrace(g.setup,frames[index].board,step))
        traceCount++
      }
      const closing=frames.at(-2).board
      const problem=solveClosing(g.setup,closing)
      if(problem){
        const t=closing.turn
        const all=choices(g.setup,closing)
        assert.equal(problem.options.length,all.length)
        assert.equal(problem.answer(g.steps.at(-1)).own,g.score[t])
        let max=-Infinity
        for(const a of all){
          const answer=problem.answer(a)
          const end=apply(g.setup,closing,a).board
          assert(end.over)
          const own=end.state[t].score,rival=end.state[other(t)].score
          assert.equal(answer.own,own)
          assert.equal(answer.rival,rival)
          assert.equal(answer.margin,own-rival)
          max=Math.max(max,own-rival)
          answers++
        }
        assert.equal(problem.best,max)
        drills++
      }
      units.append(g)
      assert(last.over)
      assert.deepEqual(scores(last),g.score)
      steps+=g.steps.length
      games++
    }
    samples.push(...pair)
  }
  if(writer){
    const ids=roster.map(f=>labels.get(rosterKey(f.tokens.map(t=>[t.key,t.count]))))
    writer.append(ids[0],ids[1],samples)
  }
  assert.equal(leagueHistory(samples).length,1)
  const result=leagueResults(leagueHistory(samples)[0])
  assert.equal(result.board.length,2)
  assert(result.board.every(t=>t.played===8&&t.first.played===4&&t.second.played===4))
}
writer?.finish(decks)
const data=units.finish()
assert.equal(traceCount,steps)
assert.equal(data.skipped,0)
assert.equal(data.decks.length,decks.length)
const sheet=[['构筑编号','作品','构筑','卡号','练习技能','投入','参赛次数','起手出现局数','上手局数','出场局数','持有未用局数','曾可打仍未用局数','未上手局数','上手总张数','打出总张数','结束时持有总张数','手牌弃置','实战动作']]
for(const row of data.decks){
  assert.equal(row.total.n,passes*16)
  assert.equal(row.seeds.size,passes*8)
  const id=labels.get(rosterKey(Array.from(row.units.values(),u=>[u.key,u.copies])))
  assert(id)
  for(const u of row.units.values()){
    assert.equal(u.seen.n,u.played.n+u.held.n)
    assert.equal(u.missed.n+u.seen.n,row.total.n)
    assert(u.seen.n>=u.opening&&u.plays>=u.played.n&&u.affordableHeld<=u.held.n)
    sheet.push([id,row.series,row.name,u.key,u.skill,u.copies,row.total.n,u.opening,u.seen.n,u.played.n,u.held.n,u.affordableHeld,u.missed.n,u.plays+u.left+u.discarded,u.plays,u.left,u.discarded,u.effectName])
  }
}
const message=[
  '组牌与对局整体验证',
  '本地完整卡文版，按主卡号去重，排除 AP。所有数字都来自本次构建。',
  total+' 种主卡，'+sources.filter(c=>practiceSignal(c)).length+' 种在基础档案中按正文动作分配练习技能。实战优先按已编译的卡效序列结算，详见卡效实测。',
  '逐卡比对模型拆解与对局映射，并核对了所有入组卡的对局快照技能。',
  db.works.length+' 部作品，'+opened+' 部有可用的 50 张方案。其余作品为 '+(blank.join('、')||'无')+'。',
  plans+' 个自动方案均通过内置亚洲构筑校验，按主卡张数去重后为 '+decks.length+' 套。逐一检查了新旧快照还原。',
  '牌表中共 '+(raidSheet.length-1)+' 处突袭投入，'+raidHits+' 处有其他卡号的低费底座。逐条核对底座范围，以容斥法验证同时上手概率。未投入低费底座的配置中有 '+repairs+' 处提供同色同费可选调整，逐项独立计算。无低费底座不代表无法登场。',
  '正文同时含查看牌库顶与加入手牌的 '+(scope.length-1)+' 种，按印刷字段可识别固定目标的 '+found+' 种，其余逐卡列明分列原因。方案中共 '+(lookupSheet.length-1)+' 条可精算检索，核对 '+swaps+' 条替换与其他检索的目标数量。',
  '检索分类中有 '+(notes.length-1)+' 种提供逐卡解读和原文依据。取满按每张实体牌只能使用一次计算。',
  drafts+' 份逐卡减至 49 张的牌表，核对了 '+repaired+' 个合法补位选项和双组重抽概率。',
  '按列表循环选择偏移 '+shifts.join('、')+' 位的对手。每套共遇到 '+(2*passes)+' 套不同构筑。每对使用 4 个随机种子，各交换一次先后手，标准均衡策略，不带指导。',
  fixtures+' 对同种子样本，共 '+games+' 局，'+steps+' 步，全部核验决策候选、回放至终局，重算比分与战绩一致。',
  drills+' 局可作最后一步练习，共 '+answers+' 个合法选择，逐一按正式结算函数执行并对照比分和最优净分。相同局面可能重复。',
  '概率采用不放回抽样，零费产能指消耗 1 AP、费用为零、有产能的非事件牌。只要 1 张时，首次未中再搁置重抽的命中概率等于一次看 14 张，已逐套复核。',
  ...(writer?['额外生成 '+games/8+' 份可导入的 8 局记录，见交换先手比分表。单独的 20 局标准与深思体验样本未计入上述统计。']:[]),
  '表格可按本次导出的构筑编号关联。单卡对局样本按构筑与卡号记录。起手为练习的 5 张，与组牌精算的 7 张分开。双方的每次出场均各计一次。上手局数等于出场与持有未用局数之和，计入手牌弃置，不计牌库直接移出。',
  '本报告检查程序一致性。练习为原创三路规则，对局结果无法预测实体赛事胜率。'
].join('\n')
writeFileSync(join(dir,'单卡对局样本.csv'),'\ufeff'+sheet.map(row=>row.map(quote).join(',')).join('\r\n'))
writeFileSync(join(dir,'整体验证.txt'),'\ufeff'+message+'\n')
console.log(message)
