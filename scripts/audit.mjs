/** Repeatable end-to-end audit of the local card index and recommendation engine.
 * Run with Node 24+. It uses exactly the public engine imported by the browser. */
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
import {makeCatalog,emptyDeck,validate,limitOf,change,tally,RESTRICTIONS,PRINTED_LIMITS} from '../src/cards.ts'
import {selectColor,fill,PROFILES,probability} from '../src/analysis.ts'
import {textList,parseList,deckCode} from '../src/io.ts'
import titles from '../public/data/works.json' with {type:'json'}
import rows from '../public/data/cards.json' with {type:'json'}
const db=makeCatalog(rows,titles)
const trials=Number(process.env.TRIALS||200000)
const report={trialsPerDeck:trials,workCount:0,main:0,ap:0,finished:0,checkedInclusions:0,monteCarloHands:0,maxAbsoluteProbabilityError:0,skipped:[],infeasibleColors:[],colorChecks:0,results:[]}
const all=new Set()
for(const c of db.all){
  assert(c.name&&c.original&&c.prints.length)
  assert(!all.has(c.id),c.id);all.add(c.id)
  assert(c.prints.every(p=>p.code.split('/')[1].replace(/★|_p\d+$/g,'').replace('_AP','-AP')===c.id),c.id)
  if(c.kind==='AP')report.ap++
  else{
    assert(c.cost>=0&&c.cost<=100&&c.ap>0&&c.color,c.id)
    assert((c.bp>0)===(c.kind==='角色'))
    report.main++
  }
}
for(const key of [...Object.keys(RESTRICTIONS),...Object.keys(PRINTED_LIMITS)])assert(all.has(key),key)
const start=Date.now()
// Independently permute 14 distinct positions with a seeded partial Fisher-Yates.
// The second set of 7 cards remains disjoint from the first even on a redraw.
let seed=19980725
function sample(hits,rounds){
  const pile=new Uint8Array(50)
  for(let i=0;i<hits;i++)pile[i]=1
  let one=0,two=0,redraw1=0,redraw2=0
  for(let r=0;r<rounds;r++){
    let a=0,b=0
    for(let i=0;i<14;i++){
      seed=(Math.imul(1664525,seed)+1013904223)>>>0
      const j=i+Math.floor(seed/4294967296*(50-i))
      const val=pile[j];pile[j]=pile[i];pile[i]=val
      if(i<7)a+=val;else b+=val
    }
    one+=Number(a>0);two+=Number(a>1);redraw1+=Number(a>0||b>0);redraw2+=Number(a>1||b>1)
  }
  return [one,two,redraw1,redraw2].map(n=>n/rounds)
}
function verify(d){
  assert.deepEqual(validate(db,d,true),[],d.series)
  const stats=tally(db,d)
  assert.equal(stats.total,50)
  assert.equal(stats.powers.reduce((s,x)=>s+x,0),50)
  let count=0
  for(const [k,v] of Object.entries(d.cards)){assert.equal(k.slice(0,3),d.series);count+=v;assert(v>0&&v<=limitOf(db.byId.get(k),d.format))}
  assert.equal(count,50)
  for(const target of ['COLOR','SPECIAL','FINAL'])assert(stats.triggers[target]<=4)
  for(const encoded of [textList(db,d),deckCode(d)]){
    const recovered=parseList(db,encoded)
    assert(recovered.deck,d.series+' '+recovered.errors.join(' · ')+' '+encoded)
    assert.deepEqual(recovered.deck.cards,d.cards)
  }
  return stats
}
for(const w of db.works){
  if(!w.available){report.skipped.push(w.id);continue}
  report.workCount++
  const blank=emptyDeck(w)
  const color=selectColor(db,blank)
  for(const profile of Object.keys(PROFILES)){
    const proposed=fill(db,blank,color,profile)
    assert(proposed,w.id+' '+color+' '+profile)
    const stats=verify(proposed.deck)
    report.finished++
    const hits=stats.producers
    const real=[probability(50,hits),probability(50,hits,2),probability(50,hits,1,7,true),probability(50,hits,2,7,true)]
    const observed=sample(hits,trials)
    report.monteCarloHands+=trials
    const err=Math.max(...observed.map((x,i)=>Math.abs(x-real[i])))
    assert(err<Math.max(.006,3.5/Math.sqrt(trials)),w.id+' '+err)
    report.maxAbsoluteProbabilityError=Math.max(report.maxAbsoluteProbabilityError,err)
    report.results.push({series:w.id,work:w.name,profile,color,producers:hits,averageCost:stats.energy/50,costCounts:stats.powers,exact:real,observed,deck:proposed.deck.cards})
  }
  for(const c of w.colors){
    const result=fill(db,blank,c)
    if(!result){report.infeasibleColors.push(w.id+' '+c);continue}
    verify(result.deck);report.colorChecks++
  }
  if(process.env.QUICK!=='1')for(const c of w.cards){
    const partial=change(blank,c,1)
    const proposed=fill(db,partial,c.color==='全'?color:c.color)
    if(!proposed){
      // A handful of single-colour branches may be too small on their own.
      assert(report.infeasibleColors.includes(w.id+' '+c.color))
      const backup=fill(db,partial,color)
      assert(backup&&backup.deck.cards[c.id]>=1,w.id+' '+c.id)
      assert.equal(validate(db,backup.deck,true).length,0)
    }else{
      assert(proposed.deck.cards[c.id]>=1)
      assert.equal(validate(db,proposed.deck,true).length,0)
    }
    report.checkedInclusions++
  }
  if(report.workCount%5===0)console.log(w.id,report.workCount,'works,',report.checkedInclusions,'one-card starts,',report.monteCarloHands,'simulations in',(Date.now()-start)/1000+'s')
}
writeFileSync(process.argv[2]||'audit-report.json',JSON.stringify(report,null,2))
console.log('Audit passed',JSON.stringify({...report,results:undefined}))
