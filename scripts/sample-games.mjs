import assert from 'node:assert/strict'
import {writeFileSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {initialDeck,EDITION} from '../src/cards.ts'
import {readBackup,planMerge} from '../src/backup.ts'
import {simulate} from '../src/coach.ts'
import {pairSummary} from '../src/paired.ts'
import {closingSet} from '../src/closingDrill.ts'
import {RULE,begin} from '../src/battle.ts'

// Fixed artificial timestamps keep a regenerated test fixture idempotent.
// The values order the samples only. Never read a browser's saved data.
const epoch=Date.parse(EDITION+'T01:00:00Z')
export function sampleWriter(db,out){
  const initial=initialDeck(db)
  const template={format:'ua-deck-studio',version:1,edition:EDITION,created:epoch,
    workspace:{active:initial.series,drafts:{[initial.series]:initial},layout:'grid',favorites:[],saved:[]},
    pools:[],matches:[],lessons:[],scratch:[]}
  function save(path,matches){
    const text=JSON.stringify({...template,matches})
    const file=readBackup(text,db)
    assert.equal(planMerge(template,file).extra,matches.length)
    assert.equal(planMerge(file,file).extra,0)
    writeFileSync(path,text)
  }
  const dir=join(out,'对局样本')
  mkdirSync(dir,{recursive:true})
  const schedule=[['A构筑编号','B构筑编号','种子','A先手时A得分','A先手时B得分','B先手时A得分','B先手时B得分','A合计净分','对应记录文件']]
  function append(a,b,games){
    const name=a+'-vs-'+b+'.json'
    for(let i=0;i<games.length;i+=2){
      const [x,y]=games.slice(i,i+2)
      assert.equal(x.setup.first,0)
      assert.equal(y.setup.first,1)
      schedule.push([a,b,x.setup.seed,...x.score,...y.score,x.score[0]-x.score[1]+y.score[0]-y.score[1],name])
    }
    const fixed=games.map(g=>({...g,id:'fx-check-'+EDITION+'-'+g.setup.seed+'-'+g.setup.first,
      date:epoch+(2*g.setup.seed+g.setup.first)*1000}))
    save(join(dir,name),fixed)
  }
  function finish(decks){
    const duo=[decks[0],decks.find(f=>f.origin!==decks[0].origin)]
    const demo=[]
    for(const thinking of [false,true]){
      const batch='fx-example-'+EDITION+(thinking?'-deep':'-standard')
      const group=[]
      for(let seed=2070;seed<2075;seed++)for(const first of [0,1]){
        const setup={v:RULE,mode:'auto',first,sides:duo,seed,styles:['均衡','均衡'],thinking,trained:false,batch}
        const i=group.length
        if(thinking)assert.deepEqual(begin(setup),begin(demo[i].setup))
        group.push(simulate(setup,batch+'-'+i,[],epoch+(demo.length+i)*60000))
      }
      assert.equal(pairSummary(group).size,5)
      demo.push(...group)
    }
    assert(closingSet(demo).length>0)
    save(join(out,'体验战绩.json'),demo)
    writeFileSync(join(out,'交换先手比分.csv'),'\ufeff'+schedule.map(row=>row.join(',')).join('\r\n'))
  }
  return {append,finish}
}
