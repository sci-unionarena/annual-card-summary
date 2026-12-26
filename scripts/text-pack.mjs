import {readFileSync,existsSync} from 'node:fs'
import {resolve,dirname,join} from 'node:path'
import {createHash} from 'node:crypto'
import {installEvidence} from '../src/evidence.ts'

export function loadText(db){
  const root=dirname(resolve(process.argv[1]))
  const path=process.env.UA_CARD_TEXT||join(root,'card-text.jsonl')
  const audit=join(dirname(path),'audit.json')
  if(!process.env.UA_CARD_TEXT&&!existsSync(path)){
    if(existsSync(audit))throw Error('缺少随附的 card-text.jsonl。请重新解压完整目录。')
    return null
  }
  const content=readFileSync(path)
  const signature=createHash('sha256').update(content).digest('hex')
  const summary=JSON.parse(readFileSync(audit,'utf8'))
  if(signature!==summary.sha256||summary.missing.length)
    throw Error('卡文文件与核验报告不匹配，已停止载入。')
  const rows=content.toString('utf8').trimEnd().split('\n').map(line=>JSON.parse(line))
  const count=installEvidence(db,rows)
  return {count,signature}
}

// Keep raw provenance side-by-side with the deck analysis. A local edit does
// not overwrite the record for the corresponding printed number.
export const textSchema=`
CREATE TABLE official_text (
  revision INTEGER, code TEXT, printing TEXT NOT NULL, lang TEXT NOT NULL, status TEXT NOT NULL,
  effect TEXT NOT NULL, trigger_text TEXT NOT NULL, source_url TEXT NOT NULL, collected TEXT,
  review TEXT NOT NULL, detail_json TEXT NOT NULL,
  PRIMARY KEY(revision,code),FOREIGN KEY(revision,code) REFERENCES cards);
CREATE TABLE mentions (
  revision INTEGER,code TEXT,section TEXT,field TEXT,label TEXT,owner TEXT,optional INTEGER,scope TEXT,
  start_at INTEGER,end_at INTEGER,excerpt TEXT,
  FOREIGN KEY(revision,code) REFERENCES official_text);
CREATE INDEX by_mention ON mentions(label,section);
CREATE INDEX by_mention_code ON mentions(revision,code);
CREATE TABLE raid_bases (
  revision INTEGER,code TEXT,base TEXT,lower_cost INTEGER,same_number INTEGER,
  PRIMARY KEY(revision,code,base),FOREIGN KEY(revision,code) REFERENCES official_text,
  FOREIGN KEY(revision,base) REFERENCES cards);
CREATE INDEX by_base ON raid_bases(revision,base);
CREATE TABLE numeric_mentions(
  revision INTEGER,code TEXT,section TEXT,kind TEXT,op TEXT,value INTEGER,unit TEXT,start_at INTEGER,end_at INTEGER,excerpt TEXT,
  FOREIGN KEY(revision,code) REFERENCES official_text);
CREATE INDEX by_quantity ON numeric_mentions(kind,value,op);
CREATE TABLE printed_references(
  ref_id INTEGER PRIMARY KEY,revision INTEGER,code TEXT,section TEXT,mode TEXT,label TEXT,side TEXT,
  excluded INTEGER,static INTEGER,risks TEXT,start_at INTEGER,end_at INTEGER,
  FOREIGN KEY(revision,code) REFERENCES official_text);
CREATE TABLE reference_hits(ref_id INTEGER REFERENCES printed_references,
  revision INTEGER, target TEXT,same_number INTEGER,
  PRIMARY KEY(ref_id,target), FOREIGN KEY(revision,target) REFERENCES cards);
CREATE INDEX by_ref_number ON reference_hits(revision,target);
CREATE INDEX by_ref_label ON printed_references(label);
CREATE VIEW referenced_by AS SELECT ref_id,revision,code AS source,target,section,mode,label,
  side,excluded,static,risks,start_at,end_at,same_number FROM
  printed_references JOIN reference_hits USING(ref_id,revision);
CREATE VIEW card_text AS SELECT c.work,c.family,c.name,c.original,c.type,c.color,c.cost,c.ap,c.bp,c.energy,
  c.traits,c.trigger_type,s.* FROM current_cards c JOIN official_text s USING(revision,code);
CREATE VIEW text_coverage AS SELECT family,work,count(*) AS checked,
  sum(status IN ('both','effect_only')) AS with_body,sum(status='trigger_only') AS trigger_only,
  sum(status='neither') AS neither,sum(lang='jp') AS jp,sum(lang='tc') AS tc
  FROM card_text GROUP BY family,work;
`
export function writer(sql,revision){
  const line=sql.prepare('INSERT INTO official_text VALUES(?,?,?,?,?,?,?,?,?,?,?)')
  const mention=sql.prepare('INSERT INTO mentions VALUES(?,?,?,?,?,?,?,?,?,?,?)')
  const base=sql.prepare('INSERT INTO raid_bases VALUES(?,?,?,?,?)')
  const n=sql.prepare('INSERT INTO numeric_mentions VALUES(?,?,?,?,?,?,?,?,?,?)')
  const ref=sql.prepare('INSERT INTO printed_references VALUES(NULL,?,?,?,?,?,?,?,?,?,?,?)')
  const hit=sql.prepare('INSERT INTO reference_hits VALUES(?,?,?,?)')
  return r=>{
    const d=r.detail
    line.run(revision,r.id,d.printing,r.language,r.status,d.effect,d.trigger,d.url,d.collected??null,JSON.stringify(r.review),JSON.stringify(r))
    for(const [section,evidence,s] of [['正文',r.body,d.effect],['触发',r.life,d.trigger]]){
      const chars=Array.from(s)
      for(const x of evidence?.numbers||[]){
        n.run(revision,r.id,section,x.kind,x.op,x.value,x.unit,x.start,x.end,chars.slice(x.start,x.end).join(''))
      }
      for(const f of evidence?.evidence||[]){
        mention.run(revision,r.id,section,f.field,f.label,f.owner??null,f.optional==null?null:+f.optional,f.scope??null,
          f.start,f.end,chars.slice(f.start,f.end).join(''))
      }
    }
    for(const m of r.references||[]){
      const id=ref.run(revision,r.id,m.section==='effect'?'正文':'触发',m.mode,m.label,m.side,
        +m.excluded,+m.static,JSON.stringify(m.risks),m.start,m.end).lastInsertRowid
      for(const code of m.targets)hit.run(id,revision,code,0)
      if(m.sameNumber)hit.run(id,revision,r.id,1)
    }
    if(r.raid?.status==='exact'){
      const raid=r.raid
      for(const id of raid.targets)base.run(revision,r.id,id,+raid.lowerTargets.includes(id),0)
      if(raid.sameNumber)base.run(revision,r.id,r.id,0,1)
    }
  }
}
export function hasText(sql){
  return !!sql.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='official_text'").get()
}
export function evidenceSearch(sql,mode,term,work){
  if(!hasText(sql))throw Error('当前数据库尚未导入卡文。请改用随包附送的新版数据库。')
  if(mode==='coverage')return sql.prepare('SELECT * FROM text_coverage ORDER BY family').all()
  if(!term)throw Error('请提供检索词或卡号。')
  const scope=work?' AND (family=? OR work=?)':'',args=work?[work,work]:[]
  if(mode==='refs'){
    const rows=sql.prepare(`SELECT work,source,name,section,mode,label,side,excluded,static,risks,same_number,
      CASE WHEN section='正文' THEN effect ELSE trigger_text END AS original_text,start_at,end_at,source_url
      FROM referenced_by a JOIN card_text c ON c.revision=a.revision AND c.code=a.source
      WHERE target=? COLLATE NOCASE`+scope+' ORDER BY source,start_at').all(term,...args)
    return {note:'检索的是卡名或特征引用。包含排除、对方及身份变更等语境，不能直接认定为联动。',total:rows.length,items:rows}
  }
  if(mode==='number'){
    const match=/^([^0-9=+<>-]+)(?:(<=|>=|=|<|>|\+|-)(\d+))?$/.exec(term)
    if(!match)throw Error('请输入数值类别，可附带卡面比较符和数字，如 BP<=3000。')
    const [_,label,op,v]=match
    const rows=sql.prepare(`SELECT work,code,name,section,kind,op,value,unit,excerpt,start_at,end_at,source_url
      FROM numeric_mentions JOIN card_text USING(revision,code) WHERE kind=?`+(op?' AND op=? AND value=?':'')+scope+' ORDER BY code,start_at')
      .all(label,...(op?[op,Number(v)]:[]),...args)
    return {note:'按原句出现的运算符和数值精确检索，保留同卡多次提及。',total:rows.length,items:rows}
  }
  if(mode==='text'){
    return sql.prepare(`SELECT work,code,name,detail_json FROM card_text WHERE
        (code=? COLLATE NOCASE OR printing=? COLLATE NOCASE OR name=? OR original=?
        OR EXISTS(SELECT 1 FROM json_each(detail_json,'$.index.prints') p WHERE json_extract(p.value,'$[0]')=? COLLATE NOCASE))`+scope)
      .all(term,term,term,term,term,...args).map(({detail_json})=>JSON.parse(detail_json))
  }
  if(mode==='base')return sql.prepare(`SELECT work,code,name,base,lower_cost,same_number
    FROM card_text JOIN raid_bases USING(revision,code) WHERE base=? COLLATE NOCASE`+scope+' ORDER BY code').all(term,...args)
  const section=mode==='body'?'正文':'触发',col=mode==='body'?'effect':'trigger_text'
  const items=sql.prepare(`SELECT work,code,name,lang,`+col+` AS original_text,source_url FROM card_text s
    WHERE `+col+`<>'-' AND (instr(lower(`+col+`),lower(?))>0 OR EXISTS(
      SELECT 1 FROM mentions m WHERE m.revision=s.revision AND m.code=s.code AND m.section=? AND m.label=?
    ))`+scope+' ORDER BY code').all(term,section,term,...args)
  return {section,total:items.length,items}
}
