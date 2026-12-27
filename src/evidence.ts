// Optional evidence for the CLI or a locally assembled studio. Keep the public index,
// offline labels, authoritative fields and user-provided text independent.
import {clean,type Card,type Catalog} from './cards.ts'
import {resolveEnergy} from './energy.ts'
import type {Clause} from './model.ts'

export const fields=['timings','actions','costs','conditions','zones','limitations','keywords'] as const
type Tag=typeof fields[number]
type Span={field:Tag;label:string;start:number;end:number;owner?:string;optional?:boolean;scope?:string}
type Facts=Record<Tag,string[]>&{review:boolean;evidence:Span[]}
export type Evidence={
  id:string;name:string;language:'tc'|'jp';work:string;type:Card['kind']
  index:{cost:number;ap:number;bp:number;gen:number;color:string;triggerType:string;traits?:string[]}
  status:'both'|'effect_only'|'trigger_only'|'neither'
  detail:{id:string;printing:string;effect:string;trigger:string;url:string;collected?:string;generatedEnergy:string;attribute:string}
  body:Facts|null;life:Facts|null;review:string[]
  references?:{section:'effect'|'trigger';mode:string;start:number;end:number;label:string;targets:string[];sameNumber:boolean;risks:string[]}[]
  raid:null|{status:'exact'|'unresolved'|'conditional'|'partial';targets:string[];labels:string[];lowerTargets:string[];sameNumber:boolean;nameResolution?:{review:string}}
  raidComparison?:{jp:{effect:string;url:string}}
  energyComparison?:{count:number;color:string;jp:string;tc:string;url:string}
  conflicts:{field:string;expected:unknown;actual:unknown;reason:string}[]
}
const store=new WeakMap<Card,Evidence>()
const energy=new WeakMap<Evidence,ReturnType<typeof resolveEnergy>>()
export function energyFor(c:Card){
  const e=store.get(c)
  const result=e&&energy.get(e)
  if(!result)return
  if(c.sourceId&&result.count!==c.gen)return {...result,count:c.gen,changed:true,
    note:'导入表格指定基础产能 '+c.gen+' 点，优先于内置卡库的 '+result.count+' 点。'}
  return result
}
export const evidenceFor=(card:Card)=>store.get(card)
export const rawText=(s:string)=>s.normalize('NFKC').trim()==='-'?'':s
export const targetCode=(id:string)=>'#'+id
function checkedSignals(facts:Facts|null,text:string){
  if(!rawText(text))return facts===null
  if(!text.trim()||!facts||!Array.isArray(facts.evidence))return false
  const size=Array.from(text).length
  for(const f of fields){
    if(!Array.isArray(facts[f])||facts[f].some(s=>!facts.evidence.some(v=>v.field===f&&v.label===s)))return false
  }
  return facts.evidence.every(e=>fields.includes(e.field)&&facts[e.field].includes(e.label)
    &&Number.isInteger(e.start)&&Number.isInteger(e.end)&&e.start>=0&&e.end<=size&&e.start<e.end)
}
export function installEvidence(db:Catalog,rows:Evidence[],allowPartial=false){
  const knownTraits=new Set(db.all.flatMap(c=>c.traits))
  const staged=new Map<Card,Evidence>()
  for(const r of rows){
    const c=db.byId.get(r.id)
    const d=r.detail
    if(!c||c.kind==='AP'||c.kind!==r.type||c.series!==r.work||d.id!==r.id||staged.has(c)||store.has(c))
      throw Error('卡文编号重复或与本地索引不符　'+r.id)
    const page=new URL(d.url)
    const print=c.prints.find(p=>p.code===d.printing)
    if(!print||!['tc','jp'].includes(r.language)||(r.language==='tc'&&!print.tc)||
      page.origin!=='https://www.unionarena-tcg.com'||page.pathname!=='/'+r.language+'/cardlist/detail_iframe.php'||
      page.searchParams.get('card_no')!==d.printing||Array.from(page.searchParams).length!==1)
      throw Error('卡文来源与印刷编号不符　'+r.id)
    const status=rawText(d.effect)?(rawText(d.trigger)?'both':'effect_only'):(rawText(d.trigger)?'trigger_only':'neither')
    if(status!==r.status||!checkedSignals(r.body,d.effect)||!checkedSignals(r.life,d.trigger))
      throw Error('卡文分栏或证据位置无效　'+r.id)
    if(c.cost!==r.index.cost||c.ap!==r.index.ap||c.bp!==r.index.bp||c.color!==r.index.color||c.gen!==r.index.gen||c.trigger!==r.index.triggerType)
      throw Error('卡文与参数表版本不一致　'+r.id)
    if(r.raid){
      const raid=r.raid,eligible=new Set(raid.targets)
      if(c.kind!=='角色'||raid.targets.some(id=>{
        const t=db.byId.get(id)
        return !t||t===c||t.kind!=='角色'||t.series!==c.series
      })||raid.lowerTargets.some(id=>!eligible.has(id)||db.byId.get(id)!.cost>=c.cost))
        throw Error('突袭底座范围不符　'+r.id)
    }
    energy.set(r,resolveEnergy(r))
    staged.set(c,r)
  }
  if(!allowPartial&&staged.size!==db.all.filter(c=>c.kind!=='AP').length)
    throw Error('官网卡文不完整，未应用此批数据。')
  for(const [c,r] of staged){
    store.set(c,r)
    if(!c.reviewed){
      c.effect=rawText(r.detail.effect)
      c.extraTrigger=rawText(r.detail.trigger)
      c.cues=[]
    }
    const terms=[r.body,r.life].flatMap(f=>f?fields.flatMap(key=>f[key]):[])
    c.match+=' '+[r.detail.effect,r.detail.trigger,...terms].map(clean).join(' ')
    // The official filter and icon can disagree. Retain the filter in r.index
    // and use the printed, parseable symbol count in this local snapshot.
    c.gen=energy.get(r)!.count
    if(!c.traits.length&&r.conflicts.some(f=>f.field==='attribute'&&f.actual===true)){
      const tags=r.detail.attribute.split(/\s*[/／]\s*/).map(s=>s.trim())
      if(tags.every(s=>knownTraits.has(s)||/^[0-9A-Za-z]+-[0-9A-Za-z]+$/.test(s)))c.traits=tags
    }
  }
  return staged.size
}
export function inheritEvidence(card:Card,known?:Card|null){
  // Only use printed predicates for a matching record. An edited spreadsheet
  // keeps its own text, labels, targets and provenance.
  const item=known&&evidenceFor(known)
  if(!known||!item||known.kind!==card.kind||known.name!==card.name||known.cost!==card.cost
    ||known.color!==card.color||known.ap!==card.ap||known.bp!==card.bp||known.trigger!==card.trigger
    ||(known.effect||'')!==(card.effect||'')||(known.extraTrigger||'')!==(card.extraTrigger||'')
    ||known.traits.join('\n')!==card.traits.join('\n'))return
  store.set(card,item)
}
const uniq=<T>(a:T[])=>[...new Set(a)]
function asRoles(spans:Span[]){
  const own:Record<string,string>={'抽牌':'抽牌','增加产能':'充能','弃牌':'弃牌','BP上升':'强化','交换':'换位','激活':'激活','降低能源需求':'减费'}
  const other:Record<string,string>={'退场':'压制','BP下降':'削弱','转为休息':'控场'}
  return uniq(spans.flatMap(v=>{
    if(v.scope||v.field!=='actions')return []
    const tag=(v.owner==='己方'?own:v.owner==='对方'?other:{})[v.label]
    return tag?[tag]:[]
  }))
}
export function textClauses(text:string,facts:Facts|null):Clause[]{
  if(!facts||!text)return []
  const sections:Clause[]=[]
  let start=0
  // Evidence offsets are Unicode code points, not JS UTF-16 code units.
  for(const part of text.split(/(?<=。)|(?<= \/ )/u)){
    const end=start+Array.from(part).length
    const spans=facts.evidence.filter(e=>e.start>=start&&e.start<end)
    const labels=(field:Tag)=>uniq(spans.filter(e=>e.field===field).map(e=>e.label))
    const fragment=part.replace(/ \/ $/,'').trim()
    if(fragment)sections.push({text:fragment,when:labels('timings'),requires:labels('conditions'),price:labels('costs'),
      targets:[],outcomes:asRoles(spans),values:fragment.match(/[+\-−]?\d+/g)??[],limits:labels('limitations'),operations:[],
      review:facts.review||!spans.length})
    start=end
  }
  return sections
}
