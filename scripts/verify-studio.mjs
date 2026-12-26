// Test exactly the cards used by the local, full-text edition of the studio.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import cards from '../public/data/cards.json' with {type:'json'}
import works from '../public/data/works.json' with {type:'json'}
import {makeCatalog,validate,tally} from '../src/cards.ts'
import {evidenceFor,installEvidence} from '../src/evidence.ts'
import {plansFor} from '../src/engines.ts'
import {exactDraw,printChance} from '../src/exact.ts'
import {practiceSignal,reconstruct,scores,toForce} from '../src/battle.ts'
import {rememberForce,recoverDeck} from '../src/arenaReport.ts'
import {scheduleLeague,playFixture,leagueHistory,leagueResults,leagueDeckKey} from '../src/league.ts'
const dir=process.argv[2]||'dist/verification'
mkdirSync(dir,{recursive:true})
const file=readFileSync(new URL('../dist/lab.html',import.meta.url),'utf8')
const body=file.split('id="localText">')[1].split('</script>')[0]
const db=makeCatalog(cards,works)
const total=installEvidence(db,JSON.parse(gunzipSync(Buffer.from(body,'base64'))))
const sources=db.all.filter(c=>c.kind!=='AP')
assert.equal(total,sources.length)
let opened=0,games=0,steps=0,plans=0,entries=0,fixtures=0
const decks=[],lines=[['作品','作品编号','体系','主色','偏好','零费产能','起手7张至少1张','起手分数','未命中时搁置再抽一次','换牌分数','触发牌','正文动作映射张数','按主卡号的数量']]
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
    assert.deepEqual(recoverDeck(db,f).deck.cards,d.cards)
    assert.deepEqual(recoverDeck(db,toForce(db,d,true)).deck.cards,d.cards)
    const counts=tally(db,d)
    const selected=counts.entries.filter(e=>e.card.kind!=='AP')
    const mapped=selected.filter(e=>practiceSignal(e.card)).reduce((n,e)=>n+e.qty,0)
    assert(selected.every(e=>evidenceFor(e.card)))
    const once=exactDraw(50,counts.producers,0,7)
    const twice=exactDraw(50,counts.producers,0,7,1,0,true)
    assert(twice.ratio>=once.ratio)
    assert.equal(twice.ratio,exactDraw(50,counts.producers,0,14).ratio)
    lines.push([w.name,w.id,p.label,p.palette,p.profile,counts.producers,printChance(once),once.fraction,printChance(twice),twice.fraction,counts.triggered,mapped,selected.map(e=>e.card.id+' × '+e.qty).join('  ')])
    plans++
    const key=leagueDeckKey(db,d)
    if(!distinct.has(key)){
      distinct.add(key)
      decks.push(f)
    }
  }
}
assert(decks.length>=2)
for(let i=0;i<decks.length;i++){
  const roster=[decks[i],decks[(i+1)%decks.length]]
  const schedule=scheduleLeague(roster,{seed:8192+4*i,cycles:4,style:'均衡',trained:false,id:'check'+i})
  const samples=[]
  for(const fixture of schedule.fixtures){
    const pair=playFixture(fixture,[],()=>String(entries++))
    assert.equal(pair[0].setup.seed,pair[1].setup.seed)
    assert.notEqual(pair[0].setup.first,pair[1].setup.first)
    fixtures++
    for(const g of pair){
      const last=reconstruct(g.setup,g.steps).at(-1).board
      assert(last.over)
      assert.deepEqual(scores(last),g.score)
      steps+=g.steps.length
      games++
    }
    samples.push(...pair)
  }
  assert.equal(leagueHistory(samples).length,1)
  const result=leagueResults(leagueHistory(samples)[0])
  assert.equal(result.board.length,2)
  assert(result.board.every(t=>t.played===8&&t.first.played===4&&t.second.played===4))
}
const message=[
  '组牌与对局整体验证',
  '本地完整卡文版，按主卡号去重，排除 AP。所有数字都来自本次构建。',
  total+' 种主卡，'+sources.filter(c=>practiceSignal(c)).length+' 种使用正文动作选择练习技能，其余使用类型、参数、关键词或触发。每种只映射一个技能。',
  db.works.length+' 部作品，'+opened+' 部有可用的 50 张方案。其余作品为 '+(blank.join('、')||'无')+'。',
  plans+' 个自动方案均通过内置亚洲构筑校验，按主卡张数去重后为 '+decks.length+' 套。逐一检查了新旧快照还原。',
  '每套与列表下一套对局，末套与首套对局。每对使用 4 个随机种子，各交换一次先后手，标准均衡策略，不带指导。',
  fixtures+' 对同种子样本，共 '+games+' 局，'+steps+' 步，全部回放至终局，重算比分与战绩一致。',
  '概率采用不放回抽样，零费产能指消耗 1 AP、费用为零、有产能的非事件牌。只要 1 张时，首次未中再搁置重抽的命中概率等于一次看 14 张，已逐套复核。',
  '本报告检查程序一致性。练习为原创三路规则，对局结果无法预测实体赛事胜率。'
].join('\n')
const quote=x=>'"'+(/^[=+\-@\t\r]/.test(String(x))?"'":'')+String(x).replaceAll('"','""')+'"'
writeFileSync(join(dir,'方案与起手概率.csv'),'\ufeff'+lines.map(row=>row.map(quote).join(',')).join('\r\n'))
writeFileSync(join(dir,'整体验证.txt'),'\ufeff'+message+'\n')
console.log(message)
