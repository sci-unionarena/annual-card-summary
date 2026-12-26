// Rebuild every colour/theme and compare it with its own draft, no gameplay
// simulations. Reconstruct opening odds independently by enumerating counts.
import assert from 'node:assert/strict'
import {writeFileSync} from 'node:fs'
import {makeCatalog,validate,limitOf,emptyDeck} from '../src/cards.ts'
import {choose,selectColor,PROFILES,fill} from '../src/analysis.ts'
import {plansFor} from '../src/engines.ts'
import {indexWork} from '../src/model.ts'
import {qualifies} from '../src/constraints.ts'
import titles from '../public/data/works.json' with {type:'json'}
import rows from '../public/data/cards.json' with {type:'json'}
const db=makeCatalog(rows,titles)
function opening(z,early){
  let wins=0
  for(let a=1;a<=7;a++)for(let b=Math.max(2-a,0);b<=7-a;b++)
    wins+=choose(z,a)*choose(early-z,b)*choose(50-early,7-a-b)
  return wins/choose(50,7)
}
const simple=[],themed=[],unavailable=[]
let checkedLinks=0,reasonCount=0
const check=(w,d,q,tag,scope)=>{
  assert.deepEqual(validate(db,d,true),[],w.id)
  const a=q.after,b=q.before
  assert(a.score>=b.score&&a.score<=100&&a.score>=0)
  for(const key of ['core','links','starters','early','supply','chain','opening'])
    assert(a[key]+1e-10>=b[key],w.id+' '+tag+' '+key+' '+b[key]+' → '+a[key])
  for(const r of [a,b])assert(Math.abs(r.chain-opening(r.starters,r.early))<1e-11)
  for(const [id,n] of Object.entries(d.cards)){
    const c=db.byId.get(id)
    assert.equal(c.series,w.id)
    assert(n<=limitOf(c,d.format))
    assert.equal(n,q.reasons[id].qty)
    assert(q.reasons[id].reasons.length>0)
    reasonCount++
  }
  const metrics=r=>Object.fromEntries(['score','chain','opening','curveError','core','links'].map(k=>[k,r[k]]))
  scope.push({work:w.name,tag,before:metrics(b),after:metrics(a),swaps:q.swaps.length})
}
for(const w of db.works){
  const built=plansFor(db,w)
  if(!w.available){assert(!built.some(p=>p.deck));unavailable.push(w.id);continue}
  assert(built.length)
  for(const [c,gs] of indexWork(w).groups)for(const g of gs){
    assert.equal(g.source,c)
    for(const t of g.targets){
      assert(t!==c&&t.series===c.series)
      if(g.rule)assert(qualifies(t,g.rule))
      else assert(t.kind==='角色'&&t.cost<c.cost)
      checkedLinks++
    }
  }
  for(const p of built){
    assert(p.deck&&p.quality,w.id)
    check(w,p.deck,p.quality,p.palette+' '+p.label+' '+p.profile,themed)
  }
  const d=emptyDeck(w),color=selectColor(db,d)
  for(const profile of Object.keys(PROFILES)){
    const result=fill(db,d,color,profile)
    assert(result)
    check(w,result.deck,result.quality,color+' '+profile,simple)
  }
}
function summarize(data){
  const mean=phase=>Object.fromEntries(Object.keys(data[0][phase]).map(k=>[k,Number((data.reduce((n,r)=>n+r[phase][k],0)/data.length).toFixed(6))]))
  return {plans:data.length,improved:data.filter(r=>r.after.score>r.before.score).length,unchanged:data.filter(r=>r.after.score===r.before.score).length,before:mean('before'),after:mean('after')}
}
const summary={works:db.works.length,unavailable,checkedLinks,reasonCount,profiles:summarize(simple),themes:summarize(themed)}
console.log(JSON.stringify(summary,null,2))
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify({summary,simple,themed},null,2)+'\n')
