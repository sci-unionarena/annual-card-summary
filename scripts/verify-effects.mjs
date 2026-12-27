// Reproduce the effect audit using ONLY the offline build and synthetic
// sample-games export. Never import a player's local files or training.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import cards from '../public/data/cards.json' with {type:'json'}
import works from '../public/data/works.json' with {type:'json'}
import {makeCatalog} from '../src/cards.ts'
import {installEvidence} from '../src/evidence.ts'
import {compileFx} from '../src/compileFx.ts'
import {labels,targetCopies,validFx,effectName,effectText,executable} from '../src/battleFx.ts'
import {mappedSkill,begin,reconstruct,scores,sameAction,resultOf} from '../src/battle.ts'
import {simulate} from '../src/coach.ts'
import {retest} from './retest-effects.mjs'
import {readBackup} from '../src/backup.ts'
import {parseLookup} from '../src/lookup.ts'
const dir=process.argv[2]||'dist/verification'
const db=makeCatalog(cards,works)
const file=readFileSync(new URL('../dist/arena.html',import.meta.url),'utf8')
installEvidence(db,JSON.parse(gunzipSync(Buffer.from(file.split('id="localText">')[1].split('</script>')[0],'base64'))))
const get=name=>readFileSync(join(dir,name),'utf8')
const csv=(file,rows)=>writeFileSync(join(dir,file),'\ufeff'+rows.map(row=>row.map(x=>{
  const v=String(x??'')
  return '"'+(/^[=+\-@\t\r]/.test(v)?"'":'')+v.replaceAll('"','""')+'"'
}).join(',')).join('\r\n'))
const roster=new Map(),coverage=new Map(),details=new Map(),ops=new Map()
const uses=new Set(),changedDecks=new Set(),seen=new Set()
const summary={main:0,compiled:0,works:0,plans:0,withEffects:0,entries:0,copies:0,types:0,triggeredTypes:0,changedTypes:0,
  games:0,steps:0,played:0,programPlays:0,programGames:0,changedGames:0,changedMoves:0,differentScores:0,differentResults:0}
const workIds=new Set()
for(const w of db.works){
  const pool=w.cards.filter(c=>c.kind!=='AP')
  for(const c of pool){
    const fx=compileFx(c,pool),token={fx:fx.length?fx:undefined,skill:mappedSkill(c)}
    const active=executable(token)
    if(active){summary.compiled++;workIds.add(w.id)}
    summary.main++
    const state=active?'卡效动作':fx.length?'仅部署':'基础技能'
    const desc=effectText(token).replaceAll('本组 ','全作品 ').replaceAll('组内 ','全作品 ')
    coverage.set(c.id,{start:[w.id,w.name,c.id,state,effectName(token),desc],active,decks:0,plays:0,checks:0,hits:0,example:[]})
  }
}
summary.works=workIds.size
function baseline(force){
  return {...force,tokens:force.tokens.map(({fx,...t})=>t)}
}
function checkRoster(id,f){
  const table=JSON.stringify(f.tokens)
  if(roster.has(id)){assert.equal(roster.get(id),table);return}
  roster.set(id,table)
  const pool=f.tokens.map(t=>db.byId.get(t.key))
  for(const [i,t] of f.tokens.entries()){
    const expected=compileFx(pool[i],pool)
    assert.deepEqual(t.fx??[],expected,t.key)
    const r=coverage.get(t.key)
    r.decks++
    if(!t.fx)continue
    assert(validFx(t.fx,pool.length))
    if(!executable(t))continue
    changedDecks.add(id);uses.add(t.key)
    summary.entries++;summary.copies+=t.count
    for(const op of t.fx){
      if(op.op==='search'){
        const rule=parseLookup(pool[i])?.rule
        assert(rule&&op.n===rule.draw&&op.take===rule.take)
        assert.deepEqual(op.ids,pool.flatMap((c,j)=>rule.matches(c)?[j]:[]))
      }
      if(op.op==='link'||op.op==='search'){
        const copies=targetCopies(t,f.tokens,op.op)
        details.set([id,t.key,op.op].join('|'),{id,key:t.key,op:op.op,copies,played:0,hits:0,example:[]})
      }
    }
  }
}
function zoneCheck(field,force){
  const counts=force.tokens.map(t=>t.count)
  for(const zone of [field.hand,field.deck,field.played,field.priorPlays,field.recent,field.discard,field.out]){
    if(zone)for(const token of zone)counts[token]--
  }
  assert(counts.every(n=>n===0))
  assert.equal(field.publicSize??5,field.hand.length)
}
const compare=[['记录文件','种子','先手','基础技能 A','基础技能 B','实战 A','实战 B','首次行动不同步骤','胜平负变化','卡效出牌','产生数值变化的步骤']]
for(const name of readdirSync(join(dir,'对局样本')).filter(n=>n.endsWith('.json')).sort()){
  const ids=name.slice(0,-5).split('-vs-')
  const matches=JSON.parse(get('对局样本/'+name)).matches
  assert.equal(matches.length,8)
  const stripped=matches[0].setup.sides.map(baseline)
  for(const game of matches){
    const {setup,steps}=game
    assert(!seen.has(game.id));seen.add(game.id)
    assert(!setup.trained&&!setup.thinking&&setup.mode==='auto')
    for(const i of [0,1])checkRoster(ids[i],setup.sides[i])
    const base={...setup,sides:stripped}
    const frames=reconstruct(setup,steps)
    assert.deepEqual(begin(base),frames[0].board)
    const shadow=simulate(base,'baseline')
    let different=0,plays=0,hits=0
    for(const [i,step] of steps.entries()){
      if(!different&&(!shadow.steps[i]||!sameAction(step,shadow.steps[i])))different=i+1
      const f=frames[i+1]
      for(const side of [0,1])zoneCheck(f.board.state[side],setup.sides[side])
      if(step.token<0)continue
      summary.played++
      const t=setup.sides[frames[i].board.turn].tokens[step.token]
      const row=coverage.get(t.key)
      row.plays++
      if(!executable(t))continue
      plays++
      assert(f.effects?.length)
      if(f.effects.some(e=>e.amount>0))hits++
      for(const e of f.effects){
        assert(Number.isInteger(e.amount)&&e.amount>=0&&e.op!=='defer')
        if(!ops.has(e.op))ops.set(e.op,{checks:0,hits:0,amount:0,types:new Set()})
        const stat=ops.get(e.op)
        if(e.op==='link'||e.op==='search'){
          const detail=details.get([ids[frames[i].board.turn],t.key,e.op].join('|'))
          detail.played++
          detail.hits+=Number(e.amount>0)
          if(!e.amount&&!detail.example.length)detail.example=[name,setup.seed,setup.first?'B':'A',i+1,e.text]
          if(!detail.copies)assert.equal(e.amount,0)
        }
        stat.types.add(t.key)
        row.checks++;stat.checks++
        stat.amount+=e.amount
        if(e.amount){row.hits++;stat.hits++}
        if(!row.example.length||!row.example[4]&&e.amount)row.example=[name,setup.seed,setup.first?'B':'A',i+1,e.amount,e.text]
      }
    }
    assert.deepEqual(scores(frames.at(-1).board),game.score)
    if(!different&&steps.length!==shadow.steps.length)different=steps.length+1
    summary.games++;summary.steps+=steps.length
    summary.programPlays+=plays;summary.programGames+=Number(plays>0);summary.changedGames+=Number(hits>0)
    summary.changedMoves+=Number(!!different)
    summary.differentScores+=Number(game.score.join()!==shadow.score.join())
    const flip=resultOf(game.score)!==resultOf(shadow.score)
    summary.differentResults+=Number(flip)
    compare.push([name,setup.seed,setup.first?'B':'A',...shadow.score,...game.score,different||'',flip?'是':'否',plays,hits])
  }
}
summary.plans=roster.size;summary.withEffects=changedDecks.size;summary.types=uses.size
const report=[['作品编号','作品','卡号','处理方式','实战动作','按全作品计算的片段说明','入组套数','打出次数','动作判定次数','产生数值次数','示例文件','种子','先手','步骤','示例数量','示例结果']]
for(const row of coverage.values()){
  summary.triggeredTypes+=Number(row.checks>0)
  summary.changedTypes+=Number(row.hits>0)
  report.push([...row.start,row.decks,row.plays,row.checks,row.hits,...(row.example.length?row.example:Array(6).fill(''))])
}
assert.equal(summary.main,coverage.size)
assert.equal(summary.games,compare.length-1)
assert.equal(summary.games,seen.size)
assert(summary.changedMoves&&summary.differentScores&&summary.differentResults)
const totals=[...ops].map(([op,v])=>({action:labels[op],checks:v.checks,hits:v.hits,amount:v.amount,types:v.types.size}))
// Compare each missing slot with the actual replacement roster. Never
// infer a hit from a projected probability or a bigger target pool.
const extras=readBackup(get('检索补强与对照.json'),db).matches
for(const game of extras){
  const [,force]=game.setup.sides
  const id=force.label.split(' ')[0]
  const frames=reconstruct(game.setup,game.steps)
  for(const t of force.tokens){
    const detail=details.get([id,t.key,'search'].join('|'))
    if(!detail)continue
    const copies=targetCopies(t,force.tokens,'search')
    if(copies===undefined||copies<=detail.copies)continue
    detail.after??={copies,played:0,hits:0}
    for(const [i,step] of game.steps.entries()){
      if(frames[i].board.turn!==1||force.tokens[step.token]?.key!==t.key)continue
      const search=frames[i+1].effects.find(x=>x.op==='search')
      detail.after.played++
      detail.after.hits+=Number(search.amount>0)
      if(search.amount)detail.after.example??=[game.setup.seed,game.setup.first?'B':'A',i+1]
    }
  }
}
const misses=[['构筑编号','卡号','动作','原组有效目标张数','判定次数','本项生效次数','全样本该卡有过正数动作','落空原因','原组文件','种子','先手','步骤','结算结果','补强版目标','补强版判定','补强版生效','补强示例种子','先手','步骤']]
let repaired=0,activated=0
const zeroTypes=new Set()
for(const d of [...details.values()].sort((a,b)=>a.copies-b.copies||b.played-a.played)){
  if(d.hits||!d.played)continue
  const reason=d.copies?(d.op==='link'?'判定时近两轮没有打出匹配底座':'查看范围内没有匹配目标'):
    (d.op==='link'?'原配无匹配低费底座':'扣除发动卡后无匹配目标')
  const any=coverage.get(d.key).hits
  if(!any)zeroTypes.add(d.key)
  if(d.after)repaired++
  if(d.after?.hits)activated++
  misses.push([d.id,d.key,labels[d.op],d.copies,d.played,d.hits,any?'有':'无',reason,...d.example,d.after?.copies,d.after?.played,d.after?.hits,...(d.after?.example??['','',''])])
}
csv('卡效落空核对.csv',misses)
assert.equal(zeroTypes.size,summary.triggeredTypes-summary.changedTypes)
const demo=readBackup(get('人机指导演示.json'),db).matches[0]
const demoFrames=reconstruct(demo.setup,demo.steps)
assert.equal(demo.setup.mode,'play')
assert.deepEqual(scores(demoFrames.at(-1).board),demo.score)
assert(demo.steps.some(s=>s.by==='coach')&&demo.steps.some(s=>s.by==='hint')&&demo.steps.some(s=>s.by==='human'))
assert(demoFrames[1].effects.some(e=>e.op==='search'&&e.looked===4&&e.amount===1))
csv('卡效覆盖与实测.csv',report)
csv('同种子卡效对照.csv',compare)
const explain=[
  '卡效实测 · 棱镜战线',
  '按主卡号去重，不含 AP。覆盖指至少能执行一个卡效动作，可为部分片段。衔接是根据精确低费底座关系设计的练习加成。',
  summary.main+' 种中 '+summary.compiled+' 种有动作，分布于 '+summary.works+' 部作品。'+summary.plans+' 套中 '+summary.withEffects+' 套带动作，合计 '+summary.types+' 种、'+summary.entries+' 个投入项、'+summary.copies+' 张。',
  summary.games+' 局，'+summary.steps+' 步。非停手 '+summary.played+' 次，打出有动作的牌 '+summary.programPlays+' 次，分布于 '+summary.programGames+' 局。其中 '+summary.changedGames+' 局至少一次产生正的动作数量。',
  summary.triggeredTypes+' 种实际判定过，'+summary.changedTypes+' 种至少一次产生正的动作数量。每步核对双方牌库、手牌、已打出、弃牌和移出共 50 张，逐卡号检查守恒。',
  '按构筑和动作拆开，'+(misses.length-1)+' 项检索或衔接判定过但全落空。其中 '+repaired+' 项在配对补强版中增加了目标，'+activated+' 项在补强样本中实际生效。见卡效落空核对表，补强示例对应检索补强与对照文件。',
  retest(db,dir,details,csv),
  '动作　　　 判定　生效　数量合计　涉及卡号',
  ...totals.map(x=>[x.action,x.checks,x.hits,x.amount,x.types].join('　')),
  '每条指令各计一次。检索按入手，弃牌按实际弃置，削弱与击破按扣除战力，衔接按获得加成。未拿到牌但移动余牌仍记为检索落空。命中后弃牌也计入弃牌行。',
  '将相同双方、起手、种子、先手和风格的整队效果关闭，保留基础技能，交给同一版标准 AI 重跑。'+summary.changedMoves+' 局出牌或落点序列有变化，'+summary.differentScores+' 局最终比分不同，'+summary.differentResults+' 局胜平负不同。两边同时切换，不能解释为胜率提升。',
  '以上只统计对局样本。卡效覆盖与实测表可按文件、种子、先手和步骤定位回放。另有独立人机演示，使用测试界面操作，种子 '+demo.setup.seed+'，'+demo.steps.length+' 步，得分 '+demo.score.join(' ∶ ')+'。'
]
writeFileSync(join(dir,'卡效实测.txt'),explain.join('\n')+'\n')
console.log(explain.join('\n'))
