import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {begin,reconstruct,scores,type Force,type Pair,type RecordGame,type Setup} from '../src/battle.ts'
import {CYCLES,MAX_GAMES,gamesNeeded,leagueHistory,leagueResults,playFixture,scheduleLeague,leagueDeckKey} from '../src/league.ts'
import {rememberForce,recoverDeck} from '../src/arenaReport.ts'
import {EDITION,makeCatalog,initialDeck,type Deck} from '../src/cards.ts'
import {readBackup,type Archive} from '../src/backup.ts'
import {plansFor} from '../src/engines.ts'

const roster=(n:number):Force[]=>Array.from({length:n},(_,i)=>({
  label:'同名方案',series:'练习',origin:'fixture',custom:true,recipe:{['card'+i]:50},
  tokens:[{key:'card'+i,name:'测试',color:'全',power:i+2,skill:'部署',cost:2,tags:[],count:50}],
}))
const config={id:'demo-1',seed:4294967295,cycles:1,trained:false,style:'稳守' as const}
const game=(setup:Setup,score:Pair<number>,date=0):RecordGame=>({
  setup,date,id:setup.seed+'-'+setup.first,score,steps:[],
})

test('循环赛在 2 至 6 队间完整配对，奇数轮空且同一轮队伍只出场一次',()=>{
  for(const size of [2,3,4,5,6])for(const cycles of CYCLES){
    const s=scheduleLeague(roster(size),{...config,cycles})
    assert.equal(s.goal,gamesNeeded(size,cycles))
    assert.ok(s.goal<=MAX_GAMES)
    assert.equal(s.fixtures.length*2,s.goal)
    const seeds=new Set<number>(),pairs=new Map<string,number>()
    let playing=new Set<number>()
    for(const [i,f] of s.fixtures.entries()){
      if(i%Math.floor(size/2)===0)playing=new Set()
      const [a,b]=f.teams
      assert.ok(a<b&&a>=0&&b<size)
      assert.ok(!playing.has(a)&&!playing.has(b))
      playing.add(a);playing.add(b)
      const key=a+'-'+b
      pairs.set(key,(pairs.get(key)??0)+1)
      const [x,y]=f.setups
      assert.equal(x.mode,'auto')
      assert.deepEqual(x.styles,['稳守','稳守'])
      assert.deepEqual(x.sides,[s.forces[a],s.forces[b]])
      assert.equal(x.seed,(config.seed+i)>>>0)
      assert.equal(x.first,0)
      assert.deepEqual(y,{...x,first:1})
      assert.deepEqual({...begin(x),turn:1},begin(y))
      seeds.add(x.seed)
    }
    assert.equal(seeds.size,s.fixtures.length)
    assert.equal(pairs.size,size*(size-1)/2)
    assert.ok([...pairs.values()].every(n=>n===cycles))
  }
  assert.equal(MAX_GAMES,120)
})

test('重复主卡、越界规模、非法轮次和种子不能进入赛程',()=>{
  for(const n of [0,1,7])assert.throws(()=>scheduleLeague(roster(n),config))
  const [one]=roster(1)
  assert.throws(()=>scheduleLeague([one,{...one,label:'仅改名'}],config))
  for(const seed of [-1,2**32,NaN,Infinity,.5])assert.throws(()=>scheduleLeague(roster(2),{...config,seed}))
  for(const cycles of [0,3,5,100000])assert.throws(()=>scheduleLeague(roster(2),{...config,cycles}))
  assert.throws(()=>scheduleLeague(roster(2),{...config,id:'bad/id'}))
})

test('保留正常批次之外的循环赛，历史按日期取回，可识别删除或重复对局',()=>{
  const a=scheduleLeague(roster(3),config),b=scheduleLeague(roster(4),{...config,id:'other'})
  const games=a.fixtures.flatMap(f=>f.setups.map(s=>game(s,[10,9],5)))
  const test=game(b.fixtures[1].setups[1],[10,10],8)
  const ignored:RecordGame[]=[undefined,'normal-batch'].map(batch=>({...test,setup:{...test.setup,batch}}))
  const history=leagueHistory([games[1],...ignored,{...test,setup:{...test.setup,mode:'play'}},test,games[0],...games.slice(2)])
  assert.equal(history.length,2)
  assert.equal(history[0].id,b.id)
  assert.equal(history[1].plan?.goal,6)
  const partial=leagueResults(history[0])
  assert.equal(partial.complete,false)
  assert.deepEqual(partial.teams.map(t=>t.index),b.fixtures[1].teams)
  const whole=leagueResults(history[1])
  assert.equal(whole.complete,true)
  assert.deepEqual(whole.teams.map(t=>t.force),a.forces)
  assert.equal(leagueResults({...history[1],games:games.slice(1)}).complete,false)
  assert.equal(leagueResults({...history[1],games:[games[1],...games.slice(1)]}).complete,false)
  assert.equal(leagueResults(history[0],b.forces).teams.length,4)
  assert.equal(leagueResults(leagueHistory([{...test,setup:{...test.setup,batch:'league-old'}}])[0]).complete,false)
})

test('积分、先后手和双方对阵表按当前行队伍计算，重名不合并',()=>{
  const [a,b]=scheduleLeague(roster(2),{...config,cycles:2}).fixtures
  const games=[game(a.setups[0],[11,7]),game(a.setups[1],[8,10]),game(b.setups[0],[10,10]),game(b.setups[1],[8,8])]
  const results=leagueResults(leagueHistory(games)[0])
  const [leader,other]=results.board
  assert.equal(leader.index,0)
  assert.equal(leader.rank,1)
  assert.equal(other.rank,2)
  assert.equal(leader.points,5)
  assert.equal(other.points,5)
  assert.deepEqual(leader.versus.get(1),{wins:1,draws:2,losses:1,played:4,delta:2,points:5})
  assert.equal(other.versus.get(0)?.delta,-2)
  assert.equal(leader.first.wins,1)
  assert.equal(leader.second.losses,1)
  assert.equal(other.first.wins,1)
  assert.equal(other.second.draws,1)
  const ties=leagueResults(leagueHistory(games.slice(2))[0])
  assert.deepEqual(ties.board.map(t=>t.rank),[1,1])
})

test('不同作品真实构筑能执行、逐步复原、备份校验并按历史恢复',()=>{
  const read=(name:string)=>JSON.parse(readFileSync(new URL('../public/data/'+name+'.json',import.meta.url),'utf8'))
  const db=makeCatalog(read('cards'),read('works'))
  const decks=['ARK','JJK'].map(key=>plansFor(db,db.titles.get(key)!).find(p=>p.deck)!.deck!)
  const withAP:Deck={...decks[0],name:'新名',cards:{...decks[0].cards,[db.works.find(w=>w.apCards.length)!.apCards[0].id]:1}}
  assert.equal(leagueDeckKey(db,decks[0]),leagueDeckKey(db,withAP))
  const forces=decks.map(d=>rememberForce(db,d))
  const schedule=scheduleLeague(forces,{...config,trained:true})
  let i=0
  const games=playFixture(schedule.fixtures[0],[],()=>'game-'+(++i))
  assert.notEqual(games[0].id,games[1].id)
  for(const g of games){
    assert.equal(g.setup.batch,schedule.id)
    assert.equal(g.setup.trained,true)
    const end=reconstruct(g.setup,g.steps).at(-1)!.board
    assert.ok(end.over)
    assert.deepEqual(scores(end),g.score)
    assert.ok(g.steps.every(s=>s.by==='ai'))
  }
  const archive:Archive={
    format:'ua-deck-studio',created:Date.now(),edition:EDITION,version:1,
    workspace:{drafts:{ARK:initialDeck(db)},active:'ARK',favorites:[],saved:[],layout:'grid'},
    pools:[],matches:games,lessons:[],scratch:[],
  }
  const restored=readBackup(JSON.stringify(archive),db)
  const {teams,complete}=leagueResults(leagueHistory(restored.matches)[0])
  assert.ok(complete)
  assert.deepEqual(teams.map(t=>recoverDeck(db,t.force).deck?.cards),decks.map(d=>d.cards))
})
