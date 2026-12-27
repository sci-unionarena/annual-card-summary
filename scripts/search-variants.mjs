// Generate alternative lists and their own importable paired practice sessions.
// Never overwrite a base list or read/write player storage.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import cards from '../public/data/cards.json' with {type:'json'}
import works from '../public/data/works.json' with {type:'json'}
import {EDITION,makeCatalog,validate,tally,initialDeck} from '../src/cards.ts'
import {installEvidence} from '../src/evidence.ts'
import {coverLookups,deckLookups,evaluateLookup} from '../src/lookup.ts'
import {plansFor} from '../src/engines.ts'
import {printChance} from '../src/exact.ts'
import {rememberForce} from '../src/arenaReport.ts'
import {readBackup,planMerge} from '../src/backup.ts'
import {scheduleLeague,playFixture} from '../src/league.ts'
const dir=process.argv[2]||'dist/verification'
const html=readFileSync(new URL('../dist/lab.html',import.meta.url),'utf8')
const db=makeCatalog(cards,works)
installEvidence(db,JSON.parse(gunzipSync(Buffer.from(html.split('id="localText">')[1].split('</script>')[0],'base64'))))
const epoch=Date.parse(EDITION+'T01:00:00Z'),initial=initialDeck(db)
const blank={format:'ua-deck-studio',version:1,edition:EDITION,created:epoch,
  workspace:{active:initial.series,drafts:{[initial.series]:initial},layout:'grid',favorites:[],saved:[]},
  pools:[],matches:[],lessons:[],scratch:[]}
const saved=[],matches=[]
const table=[['构筑编号','作品','体系','发动卡号','原可命中张数','补强后目标张数','至少一张','命中分数','取满概率','取满分数','替换明细','体系张数变化','触发张数变化','费用总和变化','原零费产能','现零费产能','补强版练习胜','平','负','起始种子','补强版主卡号与张数']]
let plans=0
for(const w of db.works)for(const plan of plansFor(db,w,'asia')){
  const orig=plan.deck
  if(!orig)continue
  const id=w.id+'-'+String(++plans).padStart(3,'0')
  const entries=deckLookups(db,orig)
  const empty=entries.filter(e=>e.result&&(e.result.hits===0||e.parsed.rule.quota?.kind==='each'&&e.result.full.favorable===0n))
  if(!empty.length)continue
  const variant=coverLookups(db,orig,plan.core,plan.members)
  assert(variant,id)
  const {deck,results,steps}=variant
  assert.deepEqual(validate(db,deck,true),[])
  assert.equal(empty.length,results.length)
  assert(steps.every(s=>s.add.color===s.remove.color))
  assert(Object.keys(orig.cards).every(key=>deck.cards[key]>0))
  const start=tally(db,orig).producers,now=tally(db,deck).producers
  assert(now>=start)
  for(const {parsed,result} of entries){
    if(!parsed.rule)continue
    const updatedOdds=evaluateLookup(db,deck,parsed.rule)
    assert(updatedOdds.hits>=result.hits,id)
    assert(updatedOdds.full.favorable>=result.full.favorable,id)
    assert.equal(orig.cards[parsed.rule.source.id],deck.cards[parsed.rule.source.id])
  }
  assert(deckLookups(db,deck).every(row=>!row.result||row.result.hits>0&&
    (row.parsed.rule.quota?.kind!=='each'||row.result.full.favorable>0n)),id)
  const name=(id+' '+plan.label+' · 检索补强').slice(0,40)
  const updated={...deck,name,savedId:'fx-cover-'+EDITION+'-'+id,date:epoch+plans*1000}
  saved.push(updated)
  const forces=[rememberForce(db,{...orig,name:(id+' '+plan.label+' · 原配').slice(0,40)}),rememberForce(db,updated)]
  const seed=84000+4*plans
  const schedule=scheduleLeague(forces,{id:'fx-cover-'+id,cycles:4,style:'均衡',seed,trained:false})
  let wins=0,ties=0,i=0
  for(const fixture of schedule.fixtures){
    const pair=playFixture(fixture,[],()=>updated.savedId+'-'+i++)
    assert.equal(pair[0].setup.seed,pair[1].setup.seed)
    assert.deepEqual(pair.map(g=>g.setup.first),[0,1])
    for(const game of pair){
      wins+=Number(game.score[1]>game.score[0])
      ties+=Number(game.score[1]===game.score[0])
      matches.push({...game,date:epoch+(2*game.setup.seed+game.setup.first)*1000})
    }
  }
  const changes=steps.map(s=>s.remove.id+' → '+s.add.id).join('，')
  const list=Object.entries(deck.cards).map(([key,n])=>key+' × '+n).join('  ')
  for(const {rule,result,before} of results)table.push([id,w.name,plan.label,rule.source.id,before.hits,result.hits,printChance(result.one),result.one.fraction,printChance(result.full),result.full.fraction,
    changes,variant.theme,variant.triggered,variant.cost,start,now,wins,ties,8-wins-ties,seed,list])
}
const text=JSON.stringify({...blank,workspace:{...blank.workspace,saved},matches})
const imported=readBackup(text,db)
assert.equal(planMerge(blank,imported).extra,saved.length+matches.length)
assert.equal(planMerge(imported,imported).extra,0)
writeFileSync(join(dir,'检索补强与对照.json'),text)
const quote=x=>'"'+(/^[=+\-@\t\r]/.test(x)&&typeof x==='string'?"'":'')+String(x).replaceAll('"','""')+'"'
writeFileSync(join(dir,'检索补强方案.csv'),'\ufeff'+table.map(row=>row.map(quote).join(',')).join('\r\n'))
console.log('校验 '+plans+' 套原配。补强 '+saved.length+' 套，共 '+(table.length-1)+' 项检索补齐缺少的目标。生成 '+matches.length+' 局配对练习，已通过导入、回放与去重校验。')
