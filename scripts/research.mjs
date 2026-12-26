// Offline batch entry point. Only writes a fresh local directory.
import {DOMParser} from '@xmldom/xmldom'
import {mkdirSync,readFileSync,writeFileSync,statSync} from 'node:fs'
import {basename,resolve,join} from 'node:path'
import {makeCatalog} from '../src/cards.ts'
import {loadText} from './text-pack.mjs'
import {readTable,FILE_LIMIT} from '../src/table.ts'
import {compilePool,install} from '../src/pools.ts'
import {methodology,research} from '../src/research.ts'
import {plansFor} from '../src/engines.ts'
import {textList} from '../src/io.ts'
import {pct as rounded} from '../src/analysis.ts'
import works from '../public/data/works.json' with {type:'json'}
import records from '../public/data/cards.json' with {type:'json'}

globalThis.DOMParser=class extends DOMParser{
  constructor(){super({onError:(level)=>{if(level!=='warning')throw Error('工作表 XML 格式错误，请另存为 .xlsx 后重试')}})}
}
const intro='卡效与组牌分析'
const one=s=>String(s??'').replace(/[\r\n\t\u0000-\u001f]+/g,' ').trim()
const pct=n=>n!==null&&n>0&&n<.0005?'<0.1%':n!==null&&n<1&&n>=.9995?'>99.9%':rounded(n)
const list=a=>a?.map(one).filter(Boolean).join(' / ')||'—'
const separator='─'.repeat(44)
function report(r){
  const s=[r.series+'　｜　'+intro,separator,
    r.main+' 种主卡　'+r.ap+' 种 AP　'+r.fullText+' 种有正文　'+r.noText+' 种已核对无正文　'+r.clauses+' 个正文片段',
    '按库存与限卡规则最多可用 '+r.capacity+' 张主卡。'+(r.review.length?'有 '+r.review.length+' 种牌需要复核文本。':''),
    '','方案概览','']
  if(!r.plans.length)s.push('没有可用的主卡，无法组牌。请检查作品、卡种和库存。')
  for(const [i,p] of r.plans.entries()){
    s.push((i+1)+'. '+p.name+'　'+p.profile+'　'+(p.ready?
      '结构分 '+p.after.score+'　零费启动 '+pct(p.after.opening)+'　起手展开 '+pct(p.after.chain)+'　体系 '+p.themeCount+'/50':
      '主卡不足，还差 '+p.shortage+' 张'))
  }
  s.push('','零费启动看起手是否有主色或通用的零费产能牌。起手展开还要求至少两张 0–2 费、1 AP 的产能牌，包含前述零费牌。','两项概率描述起手牌组成，未逐步模拟施放顺序。')
  const sets=r.plans.filter(p=>p.common)
  if(r.paths.length){
    s.push('','可测试的多步联动　按已组出的方案筛选')
    for(const kind of ['检索后展开','弃牌后回收','回手再利用']){
      const choices=r.paths.filter(t=>t.kind===kind&&t.included.length>0)
      for(const t of choices.slice(0,2)){
        s.push('  '+t.kind+'　'+t.from+' → '+t.use+'　见方案 '+t.included.join('、'),
          '    '+t.via+' → '+t.need,'    '+t.note)
      }
    }
    s.push('  完整候选和涉及卡号见 JSON 的 paths。共同出现不等于一定可用。')
  }
  if(sets.length){
    s.push('','共同目标形成的体系')
    for(const {common:c} of sets){
      const show=rows=>rows.map(t=>t.id+' '+t.name+' ×'+t.copies).join('、')
      s.push('  '+c.condition,'    发动牌 '+c.sourceCopies+' 张　'+show(c.sources),
        '    目标牌 '+c.targetCopies+' 张　'+show(c.targets),
        '    起手 7 张两类各有至少 1 张的概率为 '+pct(c.joint)+'。此处只检查牌在手中，使用仍需满足区域和费用要求。')
    }
  }
  for(const [i,p] of r.plans.entries()){
    s.push('',separator,'方案 '+(i+1)+'　'+p.name+'　｜　'+p.profile+'　'+p.basis,
      '核心候选　'+list(p.anchors),...p.evidence.map(v=>'  · '+v))
    if(!p.ready){s.push('主卡还缺 '+p.shortage+' 张，未生成完整牌组。');continue}
    const b=p.before,a=p.after
    s.push('','调整对比　初稿 → 调整稿',
      '  结构分　　　'+b.score+' → '+a.score+' / 100',
      '  零费启动　　'+pct(b.opening)+' → '+pct(a.opening)+'　主色零费产能 '+b.starters+' → '+a.starters+' 张',
      '  换牌后启动　'+pct(b.redraw)+' → '+pct(a.redraw)+'　仅在首手没有该零费牌时换牌',
      '  起手展开　　'+pct(b.chain)+' → '+pct(a.chain)+'　低费产能 '+b.early+' → '+a.early+' 张',
      '  曲线偏差　　'+b.curveError+' → '+a.curveError+' 张　按八个费用档计算距目标最少需替换的张数',
      '  费用分布　　'+p.curve.map((n,j)=>(j===7?'7+':j)+'费 '+n).join('　'),
      '  角色 '+p.types.角色+'　场地 '+p.types.场地+'　事件 '+p.types.事件+'　合计 '+p.total+' 张',
      '  限制触发　　'+['COLOR','SPECIAL','FINAL'].map(k=>k+' '+p.triggers[k]+'/4').join('　'))
    if(p.swaps.length)s.push('','单张替换',...p.swaps.map(x=>'  '+x.out+' → '+x.in+'　'+x.reason+'（+'+x.gain+'）'))
    else s.push('','当前搜索范围内，未找到满足保护条件且增分的单张替换。')
    const links=p.links.filter(l=>l.targetCopies>0)
    if(links.length)s.push('','关键联动　同一效果有多个目标时合并计数')
    for(const l of links){
      s.push('  '+l.source+' ×'+l.sourceCopies+'　'+l.kind+'　'+l.reason,
        '    不同卡号目标 '+l.targetCopies+' 张　同抽 '+pct(l.joint)+(l.top?'　看顶 '+l.top+' 张命中 '+pct(l.hit)+'（49 张中有 '+l.searchCopies+' 张符合）':''),
        '    '+l.targets.map(t=>t.name+' ×'+t.qty).join('、'))
    }
    if(p.unresolved.length)s.push('','需要核对',...p.unresolved.map(v=>'  · '+v))
    s.push('','完整主卡清单与选牌依据')
    for(const c of p.slots)s.push('  '+c.qty+' × '+c.number+'　'+c.name+'　'+c.cost+' 费　'+c.type+(c.core?'　[体系]':''),
      '    '+c.reasons.join('。')+'。')
  }
  s.push('',separator,'口径与边界',...methodology.map(t=>'  · '+t),'','需要逐句核对时，请看同目录中的卡效明细和 JSON。')
  return s.map(oneLine=>String(oneLine).replace(/\r?\n/g,' ')).join('\n')+'\n'
}
function actions(ops){
  return ops.map(o=>'    '+[o.phase,o.owner,o.kind,o.direction,o.optional?'可选':'',o.negated?'否定':'',o.review?'待核':''].filter(Boolean).join(' · ')+'　'+one(o.text))
}
function manual(r){
  const s=[r.series+'　｜　卡效逐句明细','正文和触发分别解析。待核表示动作、条件或时序存在不确定性，请按原卡表确认。']
  for(const c of r.cards){
    s.push('',separator,c.id+'　'+c.name+'　'+c.color+'　'+c.energy+' 费　'+c.type+'　'+c.source,
      '功能　'+list(c.roles)+'　　特征　'+list(c.attributes))
    if(c.officialText){
      const {detail,body,life}=c.officialText
      s.push('  官网　'+detail.printing+'　'+detail.url.replace('detail_iframe.php','detail.php'))
      if(c.source==='中文简析')s.push('  正文原文　'+detail.effect)
      if(c.trigger.description!==detail.trigger&&life)s.push('  触发原文　'+detail.trigger)
      if(body?.actions.length)s.push('  正文动作线索　'+list(body.actions))
      if(life?.actions.length)s.push('  触发动作线索　'+list(life.actions))
    }
    for(const [i,t] of c.clauses.entries()){
      s.push('  '+(i+1)+'. '+one(t.text))
      if(t.when.length)s.push('    时机　'+list(t.when))
      if(t.requires.length)s.push('    条件　'+list(t.requires))
      if(t.price.length)s.push('    资源变化　'+list(t.price))
      s.push(...actions(t.operations))
    }
    if(c.cues.length)s.push('  官网检索线索　'+list(c.cues))
    if(c.trigger.type||c.trigger.description)s.push('  触发　'+c.trigger.type+'　'+one(c.trigger.description),...actions(c.trigger.operations))
    for(const l of c.links)s.push('  '+l.kind+'　'+l.reason,'    '+(l.truncated?'范围较大，暂不评分':l.targets.length?'不同卡号候选　'+list(l.targets):'未找到不同卡号候选'))
    for(const rule of c.rules.filter(t=>!t.candidate))s.push('  不计入己方配合　'+rule.show+'　'+rule.reason)
    if(c.cautions.length)s.push('  核对　'+list(c.cautions))
  }
  return s.join('\n')+'\n'
}
function runDir(candidate){
  for(let i=0;i<1000;i++){
    const dir=resolve(candidate+(i?'-'+i:''))
    try{mkdirSync(dir,{mode:0o700});return dir}catch(e){if(e.code!=='EEXIST')throw e}
  }
  throw Error('结果目录重名过多，请指定新目录')
}
async function main(){
  const [source,out,profile]=process.argv.slice(2)
  if(!source||['-h','--help'].includes(source)){
    console.log('用法　node analyze.cjs <全卡表.xlsx 或 @ARK> [输出目录] [均衡|低费|高费]');return
  }
  if(profile&&!['均衡','低费','高费'].includes(profile))throw Error('费用偏好请填写均衡、低费或高费')
  const db=makeCatalog(records,works)
  const pack=loadText(db)
  if(pack)console.log('已载入本地官方卡文 '+pack.count+' 张，正文与触发分开分析。')
  let inputs=[],warnings=[]
  if(/^@[A-Z0-9]{3}$/i.test(source)){
    const w=db.titles.get(source.slice(1).toUpperCase())
    if(!w)throw Error('没有找到该作品。可试用 @ARK。')
    inputs.push(w)
  }else{
    if(!statSync(source).isFile()||statSync(source).size>FILE_LIMIT)throw Error('请选择 16 MB 以内的卡表文件')
    const sheets=await readTable(new File([readFileSync(source)],basename(source)))
    const parsed=compilePool(db,sheets)
    if(parsed.problems.length)throw Error('请先修正卡表，未输出残缺方案。\n'+parsed.problems.join('\n'))
    inputs=parsed.groups.map(g=>install(db,g))
    warnings=parsed.warnings
  }
  const dir=runDir(out||'卡表分析结果')
  for(const text of warnings)console.warn(text)
  const save=(file,content)=>writeFileSync(join(dir,file),content,{flag:'wx',mode:0o600})
  if(warnings.length)save('导入提示.txt','\ufeff'+warnings.join('\n')+'\n')
  for(const [i,w] of inputs.entries()){
    const r=research(db,w,profile)
    const key=String(i+1).padStart(2,'0')+'-'+w.name.replace(/[^\p{Letter}\p{Number}_-]/gu,'_').slice(0,36)+'-'
    save(key+'组牌建议.txt','\ufeff'+report(r))
    save(key+'卡效明细.txt','\ufeff'+manual(r))
    save(key+'完整分析.json',JSON.stringify({version:2,methodology,warnings,...r},null,2)+'\n')
    const lists=plansFor(db,w,'asia',profile)
    if(lists.some(p=>p.deck)){
      const folder=key+'单套牌表'
      mkdirSync(join(dir,folder),{mode:0o700})
      for(const [n,p] of lists.entries())if(p.deck){
        const name=String(n+1).padStart(2,'0')+'-'+p.palette+'-'+p.profile+'.txt'
        save(join(folder,name),'\ufeff'+textList(db,p.deck)+'\n')
      }
    }
    console.log(w.name,r.main+' 种主卡',r.clauses+' 个片段',r.plans.filter(p=>p.ready).length+' 套完整构筑')
  }
  console.log('已保存到 '+dir)
}
main().catch(e=>{console.error('分析未完成。'+e.message);process.exitCode=1})
