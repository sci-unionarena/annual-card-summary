// Run through "node scripts/check-ui.mjs --arena". Exercise only the public
// React controls and the test harness's empty, memory-backed local storage.
import assert from 'node:assert/strict'

export async function checkArena({root,storage,nodes,labelled,hasClass,many,first,button,waitFor,click}){
  const rows=table=>JSON.parse(storage.getItem('ua.offline.v1.'+table)||'[]')
  const hand=()=>first('.prism-hand')
  const boardEvents=()=>first('.fx-events',first('.prism-board'))
  const actualEvents=()=>first('.fx-events',first('.dr'))
  const seed=8
  await waitFor(()=>button('开始人机练习')&&!first('.prism-launch').disabled)
  assert.equal(root.getElementById('localText'),null)
  assert.equal(many('.fx-count').length,2)
  const input=labelled('固定种子')
  async function typeSeed(s){
    input.value=String(s)
    await click(input,null,'input')
  }
  await typeSeed('4294967296')
  assert.equal(first('.prism-launch').disabled,true)
  await typeSeed('4294967295')
  assert.equal(first('.prism-launch').disabled,false)
  await typeSeed('-1')
  assert.equal(first('.prism-launch').disabled,true)
  await typeSeed(0)
  assert.equal(first('.prism-launch').disabled,false)
  await click(labelled('清空固定种子'))
  assert.equal(input.value,'')
  await typeSeed(seed)
  const guide=nodes('button',first('.prism-setup')).find(b=>b.getAttribute('role')==='switch'&&b.textContent.startsWith('指导 AI'))
  await click(guide)
  assert.equal(guide.getAttribute('aria-checked'),'true')
  await click('开始人机练习')
  await waitFor(()=>hand()&&rows('scratch').length)
  assert.equal(rows('scratch')[0].game.setup.seed,seed)
  assert.match(first('.prism-logfooter').textContent,/种子 8/)
  console.log('Arena opens directly, seed validation and local pending match OK')

  // This opening offers the player a four-card search and the opponent
  // another search. Coach the opponent to use a different lane.
  await click('AI 建议')
  const ours=first('.best',hand())
  assert.equal(ours.getAttribute('data-fx'),'true')
  assert.match(ours.textContent,/检索/)
  assert.match(first('.prism-advice').textContent,/看顶 4 张/)
  await click(ours)
  assert.match(first('.prism-tip').textContent,/看顶 4 张.*ARK-1-061/)
  assert.match(first('.fx-targets',first('.prism-field')).textContent,/检索目标/)
  await click('采纳建议')
  await waitFor(()=>button('按 AI 计划执行'))
  assert.match(boardEvents().textContent,/查看 4 张，取入 1 张，3 张沉底/)
  const slots=nodes('div',first('.fx-slots',boardEvents()))
  assert.equal(slots.length,4)
  assert.equal(slots.filter(s=>s.textContent.includes('取入手牌')).length,1)
  assert.equal(slots.filter(s=>s.textContent.includes('沉底')).length,3)
  const firstEvent=boardEvents().textContent
  const theirs=first('.best',hand())
  assert.match(theirs.textContent,/检索/)
  const advice=first('.prism-advice').textContent
  assert.match(advice,/AI 计划/)
  await click(theirs)
  const lane=advice.includes('→ 左路')?'中路':'左路'
  await click(labelled('选择'+lane))
  await click('纠正并执行')
  await waitFor(()=>rows('lessons').length===1)
  const [lesson]=rows('lessons')
  assert.equal(lesson.before.id,lesson.after.id)
  assert.notEqual(lesson.before.lane,lesson.after.lane)
  assert(lesson.to.endsWith(lane))
  assert.match(boardEvents().textContent,/第 2 步结算.*查看/)
  assert(!first('.fx-slots',boardEvents()),'live opponent search must hide the identities')
  const secondEvent=boardEvents().textContent
  assert(many('.fx-log').length>=2)
  console.log('Resolved two searches, followed player advice and saved AI lane correction',lesson.from,'=>',lesson.to)

  let manual=false
  for(let i=2;i<24&&!first('.prism-finish');i++){
    if(button('按 AI 计划执行'))await click('按 AI 计划执行')
    else{
      const card=nodes('button',hand()).find(b=>!hasClass(b,'locked'))
      if(card&&!manual){
        await click(card)
        await click(labelled('选择中路'))
        await click('出牌')
        manual=true
      }else{
        await click('AI 建议')
        await click('采纳建议')
      }
    }
  }
  await waitFor(()=>first('.prism-finish')&&rows('matches').length===1)
  assert(manual)
  assert.deepEqual(rows('scratch'),[])
  const [game]=rows('matches')
  assert.equal(game.setup.seed,seed)
  assert.equal(game.setup.mode,'play')
  assert.equal(game.steps[0].by,'hint')
  assert.equal(game.steps[1].by,'coach')
  assert.equal(game.steps[1].lane,lesson.after.lane)
  assert.equal(game.steps[1].proposed.lane,lesson.before.lane)
  assert(game.steps.some(s=>s.by==='human'&&s.token>=0))
  assert(game.steps.some(s=>s.by==='ai'))
  assert(game.steps.every(s=>s.trace?.reason&&s.trace.top.length))
  assert.equal(many('b',first('.prism-recap')).length,6)
  assert(first('.prism-finish').textContent.includes(game.score.join(' ∶ ')))
  console.log('Played through all six rounds, saved one traced match',game.steps.length,'steps',game.score)

  await click('逐步回放')
  await waitFor(()=>labelled('下一次卡效结算'))
  assert(!boardEvents())
  assert.equal(labelled('上一次卡效结算').disabled,true)
  await click(labelled('下一次卡效结算'))
  assert.equal(boardEvents().textContent,firstEvent)
  assert.match(actualEvents().textContent,/查看 4 张，取入 1 张/)
  await click(labelled('下一次卡效结算'))
  assert(boardEvents().textContent.startsWith(secondEvent))
  assert(first('.fx-slots',boardEvents()),'completed replay can inspect the opponent search')
  assert.match(first('.dr').textContent,/玩家纠正/)
  await click(labelled('上一次卡效结算'))
  assert.equal(boardEvents().textContent,firstEvent)
  await click('返回记录')
  await waitFor(()=>first('.pa-title'))
  await click(first('.pa-title'))
  await click(many('.pa-report-row').find(b=>b.textContent.includes(game.setup.sides[0].label)))
  assert.match(first('.pa-effects').textContent,/卡效实测/)
  assert.match(first('.pa-targets').textContent,/ARK-1-061 · 检索/)
  await click(labelled('回看检索生效'))
  await waitFor(()=>first('.prism-board'))
  assert.equal(boardEvents().textContent,firstEvent)
  assert.match(actualEvents().textContent,/查看 4 张，取入 1 张/)
  assert.deepEqual(rows('matches'),[game])
  assert.deepEqual(rows('lessons'),[lesson])
  console.log('Replay seeks and measured search success return to original effects without changing history')
}
