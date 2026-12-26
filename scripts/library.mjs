// Local card memory. Each revision is a complete, immutable work snapshot.
// New full tables are appended atomically. No network or external process.
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,statSync,existsSync,openSync,closeSync} from 'node:fs'
import {basename} from 'node:path'
import {DOMParser} from '@xmldom/xmldom'
import {makeCatalog,EDITION,displayId,limitOf,siteLink} from '../src/cards.ts'
import {evidenceFor} from '../src/evidence.ts'
import {loadText,textSchema,writer,hasText,evidenceSearch} from './text-pack.mjs'
import {indexWork,cardModel} from '../src/model.ts'
import {plansFor} from '../src/engines.ts'
import {routes} from '../src/routes.ts'
import {readTable,FILE_LIMIT} from '../src/table.ts'
import {compilePool,install} from '../src/pools.ts'
import records from '../public/data/cards.json' with {type:'json'}
import works from '../public/data/works.json' with {type:'json'}

const schema=`
PRAGMA application_id=1430348850;
PRAGMA user_version=1;
CREATE TABLE revisions (
  revision INTEGER PRIMARY KEY, family TEXT NOT NULL, work TEXT NOT NULL, origin TEXT NOT NULL,
  edition TEXT NOT NULL, parent INTEGER REFERENCES revisions, UNIQUE(family,edition));
CREATE VIEW current_works AS SELECT * FROM revisions WHERE revision IN (SELECT MAX(revision) FROM revisions GROUP BY family);
CREATE TABLE cards (
  revision INTEGER REFERENCES revisions, code TEXT, name TEXT NOT NULL, original TEXT, type TEXT, color TEXT,
  cost INTEGER, ap INTEGER, bp INTEGER, energy INTEGER, traits TEXT, keywords TEXT,
  effect TEXT, trigger_type TEXT, trigger_text TEXT, stock INTEGER, legal_max INTEGER, source TEXT,
  note TEXT, tags TEXT, official_url TEXT, prints TEXT, raw_json TEXT NOT NULL, PRIMARY KEY(revision,code));
CREATE INDEX card_number ON cards(code);
CREATE INDEX card_name ON cards(name);
CREATE VIEW current_cards AS SELECT w.family,w.work,w.origin,w.edition,c.* FROM cards c JOIN current_works w USING(revision);
CREATE TABLE models(revision INTEGER,code TEXT,detail_json TEXT NOT NULL,
  PRIMARY KEY(revision,code),FOREIGN KEY(revision,code) REFERENCES cards);
CREATE TABLE targets(revision INTEGER,source TEXT,target TEXT,kind TEXT,reason TEXT,fragment TEXT,
  FOREIGN KEY(revision,source) REFERENCES cards, FOREIGN KEY(revision,target) REFERENCES cards);
CREATE INDEX by_source ON targets(revision,source);
CREATE INDEX by_target ON targets(revision,target);
CREATE VIEW reverse_lookup AS
  SELECT a.work,t.revision,t.target,b.name AS target_name,t.source,a.name AS source_name,t.kind,t.reason,t.fragment
  FROM targets t JOIN current_cards a ON a.revision=t.revision AND a.code=t.source
  JOIN cards b ON b.revision=t.revision AND b.code=t.target;
CREATE TABLE paths(revision INTEGER,kind TEXT,provider TEXT,consumer TEXT,common_ids TEXT,via TEXT,need TEXT,note TEXT,
  FOREIGN KEY(revision,provider) REFERENCES cards,FOREIGN KEY(revision,consumer) REFERENCES cards);
CREATE TABLE decks(revision INTEGER,plan_id INTEGER,theme TEXT,palette TEXT,basis TEXT,style TEXT,quality TEXT,
  PRIMARY KEY(revision,plan_id),FOREIGN KEY(revision) REFERENCES revisions);
CREATE TABLE inclusions(revision INTEGER,plan_id INTEGER,code TEXT,copies INTEGER,reasons TEXT,
  PRIMARY KEY(revision,plan_id,code),FOREIGN KEY(revision,plan_id) REFERENCES decks,FOREIGN KEY(revision,code) REFERENCES cards);
CREATE TABLE changes(revision INTEGER REFERENCES revisions,kind TEXT,code TEXT,detail TEXT);
CREATE VIEW coverage AS SELECT family,work,revision,count(*) AS cards, sum(type='AP') AS ap,
  sum(source IN ('中文简析','导入原文','官网原文')) AS with_effect,
  sum(source='无正文') AS no_body, sum(source='索引线索') AS hint_only,
  sum(source='仅参数') AS stats_only FROM current_cards GROUP BY family,work,revision;
`
const join=a=>a.join(' / ')
const json=JSON.stringify
function writeWork(sql,db,w,origin){
  const family=origin==='内置'?w.id:'表格/'+w.name
  const edition=origin==='内置'?EDITION:w.id
  const prior=sql.prepare('SELECT revision FROM current_works WHERE family=?').get(family)?.revision??null
  const existing=sql.prepare('SELECT revision FROM revisions WHERE family=? AND edition=?').get(family,edition)
  if(existing)return {work:w.name,revision:existing.revision,status:'已存在，未重复保存',current:prior}
  const revision=sql.prepare('INSERT INTO revisions(family,work,origin,edition,parent) VALUES(?,?,?,?,?)')
    .run(family,w.name,origin,edition,prior).lastInsertRowid
  const put=(table,n)=>{
    const statement=sql.prepare('INSERT INTO '+table+' VALUES('+Array(n).fill('?').join(',')+')')
    return (...args)=>statement.run(revision,...args)
  }
  const card=put('cards',23),model=put('models',3),target=put('targets',6),path=put('paths',8),deck=put('decks',7),member=put('inclusions',5)
  const groups=indexWork(w).groups
  for(const c of w.cards.concat(w.apCards)){
    const key=displayId(c),m=c.kind==='AP'?null:cardModel(c)
    const {match,series,id,prints,...raw}=c
    const href=(!w.custom||c.official)&&c.prints.length?siteLink(c.prints[0]):null
    card(key,c.name,c.original,c.kind,c.color,c.cost,c.ap,c.bp,c.gen,join(c.traits),join(c.keywords),
      c.effect||'',c.trigger,m?.trigger.description||c.extraTrigger||'',c.stock??null,limitOf(c,'asia'),m?.source||'行动点',
      join(m?.cautions||[]),join(m?.roles||[]),href,json(prints),json(raw))
    if(m)model(key,json(m))
  }
  if(origin==='内置'){
    const save=writer(sql,revision)
    for(const c of w.cards){
      const item=evidenceFor(c)
      if(item)save(item)
    }
  }
  for(const [c,links] of groups)for(const g of links)if(!g.truncated)for(const t of g.targets){
    target(displayId(c),displayId(t),g.kind,g.reason,g.fragment)
  }
  for(const line of routes(w.cards.filter(c=>limitOf(c,'asia')>0),groups)){
    path(line.kind,displayId(line.from),displayId(line.use),json(line.choices.map(displayId)),line.via,line.need,line.note)
  }
  const plans=plansFor(db,w)
  for(const [i,p] of plans.entries())if(p.deck&&p.quality){
    const {before,after}=p.quality
    deck(i+1,p.label,p.palette,p.category,p.profile,json({before,after}))
    for(const {card:c,qty} of p.stats.entries)member(i+1,displayId(c),qty,json(p.quality.reasons[c.id].reasons))
  }
  if(prior){
    const delta=put('changes',4)
    const fields=['name','type','color','cost','ap','bp','energy','traits','keywords','effect','trigger_type','trigger_text','stock','legal_max']
    const scan=r=>sql.prepare('SELECT code,raw_json,'+fields.join(',')+' FROM cards WHERE revision=?').all(r)
    const prev=new Map(scan(prior).map(c=>[c.code,c]))
    for(const c of scan(revision)){
      const old=prev.get(c.code)
      if(!old)delta('新增',c.code,c.name)
      else if(old.raw_json!==c.raw_json){
        const changed=fields.filter(k=>old[k]!==c[k])
        delta('变动',c.code,changed.join(', ')||'其他字段')
      }
      prev.delete(c.code)
    }
    for(const [code,c] of prev)delta('本版未收录',code,c.name)
    const links=r=>sql.prepare('SELECT DISTINCT source,target,kind,reason FROM targets WHERE revision=?').all(r)
    const left=new Map(links(prior).map(t=>[json(t),t]))
    for(const t of links(revision))if(!left.delete(json(t)))delta('新增联动',t.source,json(t))
    for(const t of left.values())delta('退出联动',t.source,json(t))
  }
  return {work:w.name,revision,parent:prior,main:w.cards.length,ap:w.apCards.length,plans:plans.filter(p=>p.deck).length,
    changes:sql.prepare('SELECT kind,count(*) AS n FROM changes WHERE revision=? GROUP BY kind').all(revision)}
}
function version(sql){
  if(sql.prepare('PRAGMA application_id').get().application_id!==1430348850||sql.prepare('PRAGMA user_version').get().user_version!==1)
    throw Error('数据库版本不受支持。请使用本工具生成的卡库。')
}
function read(sql,mode,term,work){
  if(['coverage','text','body','trigger','base','refs','number'].includes(mode))return evidenceSearch(sql,mode,term,work)
  if(mode==='summary')return sql.prepare('SELECT * FROM coverage ORDER BY work').all()
  if(mode==='history')return sql.prepare('SELECT * FROM revisions ORDER BY revision DESC').all()
  if(mode==='changes')return sql.prepare('SELECT * FROM changes WHERE revision=?').all(Number(term))
  if(!term)throw Error('请输入卡名、卡号或关键词。')
  const scope=work?' AND (family=? OR work=?)':'',args=work?[work,work]:[]
  if(mode==='find'){
    const extra=hasText(sql)?` OR EXISTS(SELECT 1 FROM official_text t WHERE t.revision=c.revision AND t.code=c.code AND instr(lower(t.effect||' '||t.trigger_text),lower(?))>0)
      OR EXISTS(SELECT 1 FROM mentions m WHERE m.revision=c.revision AND m.code=c.code AND m.label=?)`:''
    return sql.prepare(`SELECT work,revision,code,name,type,color,cost,ap,bp,source,tags FROM current_cards c
      WHERE (instr(lower(code||' '||name||' '||original||' '||effect||' '||trigger_text||' '||traits||' '||keywords||' '||tags),lower(?))>0`+extra+')'+scope+' LIMIT 100')
      .all(term,...(extra?[term,term]:[]),...args)
  }
  if(mode!=='trace')throw Error('未知命令。可用 build、import、find、trace、summary、history、changes、coverage、text、body、trigger、base、refs、number。')
  const hits=sql.prepare('SELECT * FROM current_cards WHERE code=? COLLATE NOCASE'+scope).all(term,...args)
  return hits.map(c=>{
    const {raw_json,prints,...card}=c
    const q=(query,...args)=>sql.prepare(query).all(c.revision,...args)
    return {card,
      officialText:hasText(sql)?JSON.parse(q('SELECT detail_json FROM official_text WHERE revision=? AND code=?',c.code)[0]?.detail_json||'null'):null,
      incoming:q('SELECT source,source_name,kind,reason,fragment FROM reverse_lookup WHERE revision=? AND target=?',c.code),
      outgoing:q('SELECT target,target_name,kind,reason,fragment FROM reverse_lookup WHERE revision=? AND source=?',c.code),
      paths:q('SELECT * FROM paths WHERE revision=? AND (provider=? OR consumer=? OR EXISTS (SELECT 1 FROM json_each(common_ids) WHERE value=?))',c.code,c.code,c.code),
      decks:q('SELECT theme,palette,style,copies,reasons FROM inclusions JOIN decks USING(revision,plan_id) WHERE revision=? AND code=?',c.code),
      model:JSON.parse(q('SELECT detail_json FROM models WHERE revision=? AND code=?',c.code)[0]?.detail_json||'null')}
  })
}
async function main(){
  const [mode,file,term,work]=process.argv.slice(2)
  if(!mode||!file)return console.log('node library.cjs build|import|summary|find|trace|history|changes|coverage|text|body|trigger|base|refs|number cards.sqlite [参数] [作品]')
  const create=mode==='build',load=mode==='import'
  let db,items,pack
  if(load||create){
    db=makeCatalog(records,works)
    pack=loadText(db)
    if(load){
      globalThis.DOMParser=class extends DOMParser{constructor(){super({onError:level=>{if(level!=='warning')throw Error('工作表 XML 格式错误')}})}}
      if(!term||!statSync(term).isFile()||statSync(term).size>FILE_LIMIT)throw Error('导入需要单个 16 MB 以内的全卡表。')
      const sheets=await readTable(new File([readFileSync(term)],basename(term)))
      const report=compilePool(db,sheets)
      if(report.problems.length)throw Error(report.problems.join('\n'))
      if(report.warnings.length)console.error(report.warnings.join('\n'))
      items=report.groups.map(g=>install(db,g))
    }else items=db.works
  }
  if(create)closeSync(openSync(file,'wx',0o600))
  else if(!existsSync(file))throw Error('卡库不存在。请先用 build 创建，或复制随附卡库。')
  const sql=new DatabaseSync(file,{readOnly:!(load||create),allowExtension:false})
  try{
    sql.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;')
    if(load||create){
      sql.exec('BEGIN IMMEDIATE')
      try{
        if(create)sql.exec(schema+textSchema)
        version(sql)
        const reports=items.map(w=>writeWork(sql,db,w,create?'内置':'导入'))
        if(sql.prepare('PRAGMA foreign_key_check').get())throw Error('关联不完整，跳过保存。')
        sql.exec('COMMIT')
        console.log(json(create?{works:reports.length,cards:db.all.length,pack}:reports))
      }catch(e){sql.exec('ROLLBACK');throw e}
    }else{
      version(sql)
      console.log(JSON.stringify(read(sql,mode,term,work),null,2))
    }
  }finally{sql.close()}
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
