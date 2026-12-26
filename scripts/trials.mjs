import {readFileSync,writeFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {makeCatalog,validate} from '../src/cards.ts'
import {analyze} from '../src/engines.ts'
import {compilePool,install} from '../src/pools.ts'
import {sampleRows} from '../src/sample.ts'
import {toForce,reconstruct,resultOf,begin,scores,STYLES,apply,sameAction,legal} from '../src/battle.ts'
import {simulate,rank,lesson} from '../src/coach.ts'
const read=path=>JSON.parse(readFileSync('public/data/'+path+'.json'))
const db=makeCatalog(read('cards'),read('works'))
const pool=compilePool(db,[{rows:sampleRows(),name:'template'}])
assert.deepEqual(pool.problems,[])
const example=install(db,pool.groups[0])
const loops=Number(process.env.PAIRS||60)
const report={iterations:loops,works:0,plans:0,games:0,actions:0,coached:0,initialWins:0,ties:0,reversals:0,points:[0,0],meanSteps:0,distribution:[],by:[]}
const started=Date.now()
for(const work of db.works){
  if(!work.available)continue
  const decks=analyze(db,work)
  assert(decks.length>0,'missing plans for '+work.name)
  for(const plan of decks)assert.deepEqual(validate(db,plan.deck,true),[])
  report.works++
  report.plans+=decks.length
  const profiles=decks.map(p=>toForce(db,p.deck))
  const entry={work:work.id,plans:decks.length,sample:work===example,games:0,firstWins:0,ties:0}
  for(let n=0;n<loops;n++){
    let [one,two]=[profiles[n%profiles.length],profiles[(n+1+Math.floor(n/profiles.length))%profiles.length]]
    const seed=(123478+n*1987+report.works*103)>>>0
    const paired=[]
    for(const first of [0,1]){
      const s={v:1,first,mode:'auto',sides:[one,two],seed,styles:[STYLES[n%3],STYLES[Math.floor(n/3)%3]],trained:true}
      const id=String(report.games++)
      const match=simulate(s,id,[],0)
      assert(match.steps.length>=12&&match.steps.length<=24)
      const game=reconstruct(s,match.steps)
      const end=game.at(-1).board
      assert.equal(end.over,true)
      assert.deepEqual(scores(end),match.score)
      assert.equal(game.filter(f=>f.result).length,6)
      assert(match.score[0]+match.score[1]<=24)
      for(let j=0;j<game.length;j++){
        const b=game[j].board
        for(const p of b.state){
          assert(p.hand.length<=5&&p.spent<=2&&p.energy>=0&&p.power.every(n=>n>=0))
        }
        if(j>=match.steps.length)continue
        assert(legal(s,b,match.steps[j]))
        if(n%10===0&&j%5===0){
          const moves=rank(s,b)
          const best=moves[0].a
          assert(sameAction(best,match.steps[j]))
          // Verify that neither a hidden draw nor the opposing hand changes a suggestion.
          const modified=structuredClone(b)
          modified.state[1-b.turn].hand=[0,0,0]
          modified.state.forEach(p=>p.deck.reverse())
          assert(sameAction(best,rank(s,modified)[0].a))
          if(moves.length>1){
            const alternative=moves[1].a
            const changed=rank(s,b,[lesson(s,b,best,alternative)])[0]
            assert(sameAction(changed.a,alternative))
            assert(sameAction(rank({...s,trained:false},b,[lesson(s,b,best,alternative)])[0].a,best))
            report.coached++
          }
        }
      }
      report.actions+=match.steps.length
      report.distribution[match.steps.length]=(report.distribution[match.steps.length]||0)+1
      entry.games++
      const winner=resultOf(match.score)
      paired.push(winner)
      if(winner===-1){report.ties++;entry.ties++}
      if(winner===first){report.initialWins++;entry.firstWins++}
      report.points[0]+=match.score[first]
      report.points[1]+=match.score[1-first]
    }
    if(paired[0]!==paired[1])report.reversals++
  }
  report.by.push(entry)
  if(report.works%10===0||report.works===1)console.log({works:report.works,games:report.games,seconds:(Date.now()-started)/1000})
}
report.meanSteps=report.actions/report.games
console.log({...report,by:undefined,seconds:(Date.now()-started)/1000})
if(process.argv[2])writeFileSync(process.argv[2],JSON.stringify(report,null,2))
