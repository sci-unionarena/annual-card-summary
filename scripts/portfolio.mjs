// Produce a readable index for the built-in collection and the reproducible
// stress report. The built-in edition is kept apart from user imports.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,writeFileSync} from 'node:fs'
const sql=new DatabaseSync(process.argv[2],{readOnly:true,allowExtension:false})
sql.exec('PRAGMA trusted_schema=OFF')
const bench=JSON.parse(readFileSync('verification/analysis/stress.json','utf8'))
const audit=JSON.parse(readFileSync('verification/analysis/comparison.json','utf8'))
const overview=sql.prepare("SELECT c.* FROM coverage c JOIN revisions r USING(revision) WHERE r.origin='内置' ORDER BY c.revision").all()
const tally=key=>overview.reduce((n,r)=>n+r[key],0)
const deckList=sql.prepare('SELECT * FROM decks WHERE revision=? ORDER BY plan_id')
const hits=sql.prepare('SELECT kind,count(*) AS n FROM targets WHERE revision=? GROUP BY kind')
const priority=sql.prepare(`SELECT c.code,c.name,c.source, COUNT(DISTINCT d.plan_id) AS plans, SUM(d.copies) AS n
  FROM cards c JOIN inclusions d USING(revision,code)
  WHERE c.revision=? AND source IN ('索引线索','仅参数') GROUP BY c.code
  ORDER BY plans DESC,n DESC,c.code LIMIT 3`)
const pct=n=>(100*n).toFixed(2)+'%'
const {summary:s}=bench
const line='─'.repeat(52)
const out=['全卡库研究报告　｜　卡效覆盖、体系与供能',line,
  overview.length+' 部作品　'+(tally('cards')-tally('ap')).toLocaleString('en')+' 种主卡　'+tally('ap')+' 种行动点卡',
  '有正文简析 '+tally('with_effect')+' 种　已核对无正文 '+tally('no_body')+' 种　仅检索线索 '+tally('hint_only')+' 种　仅参数和关键词 '+tally('stats_only')+' 种',
  '来源为 UNION ARENA 日版、亚洲版公开卡号索引及本地整理的中文简析。按卡号合并异画版本。',
  '',
  '这份报告能回答什么',
  '  1. 哪些作品有足够主卡，已有方案的起手供能是否稳定。',
  '  2. 哪些配合有正文依据，哪些仅由同名和突袭关键词推断。',
  '  3. 如果分批补录正文，哪些卡能优先覆盖本作品更多已生成的构筑。',
  '',
  '供能检验　'+s.works+' 部可组作品，'+s.plans+' 套体系方案，每套权重相同。',
  '  无放回看 9 张，从 0 点起，最多放 4 张主色或通用、1 AP、有产能的非事件牌。',
  '  用费用作为门槛，按印刷产能累积。不计回合、换牌、额外效果、对手干扰和登场限制。',
  '  精确枚举不同费用与产能组合，并用 '+s.pairedHands.toLocaleString('en')+' 组配对随机样本交叉检查。下面列出精确结果。']
for(const [n,e] of Object.entries(s.energy)){
  out.push('  达到 '+n+' 点　'+pct(e.before)+' → '+pct(e.after)+'　'+e.improved+' 套提升、'+e.unchanged+' 套持平、'+e.declined+' 套下降')
}
out.push('  此项衡量静态供能，未验证比赛表现。每套用相同目标下自己的初稿作为对照。','',
  '联动证据',
  '  卡号关系共 '+audit.summary.checkedLinks.toLocaleString('en')+' 条。每条表示某张牌的筛选条件与另一种卡号相符，或该卡号符合同名低费推断。',
  '  张数、区域、发动代价和时机仍可能阻止配合。缺少完整文本时，不能把检索词当作可执行卡效。',
  '  入选频次按程序生成的候选方案统计，不代表赛事使用率。每部作品优先列出最多 3 个待补正卡号，先按覆盖方案数，再按总张数排序。')
for(const c of overview){
  const decks=deckList.all(c.revision),groups=hits.all(c.revision),focus=priority.all(c.revision)
  const power=bench.byWork[c.family]
  if(decks.length!==(power?.plans??0))throw Error('方案数量不一致 '+c.family)
  out.push('',line,c.family+'　'+c.work+'　｜　'+(c.cards-c.ap)+' 种主卡　'+c.ap+' 种 AP',
    '  正文 '+c.with_effect+'　已核对无正文 '+c.no_body+'　检索线索 '+c.hint_only+'　仅参数 '+c.stats_only)
  if(!decks.length){out.push('  可用数量不足 50 张，保留卡号索引，不生成卡组。');continue}
  out.push('  候选关系　'+(groups.map(g=>g.kind+' '+g.n).join('　')||'未发现可核对的目标关系'),
    '  已生成 '+decks.length+' 套　'+decks.map(d=>d.palette+'·'+d.theme).join(' / '),
    '  前 9 张达到 4 点产能　'+pct(power.energy[4].before)+' → '+pct(power.energy[4].after))
  if(focus.length)out.push('  优先补正文　'+focus.map(t=>t.code+' '+t.name+'（'+t.plans+' 套，合计 '+t.n+' 张）').join('　'))
}
sql.close()
writeFileSync(process.argv[3],'\ufeff'+out.join('\n')+'\n')
