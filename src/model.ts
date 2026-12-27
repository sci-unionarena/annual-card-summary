import {compileFx} from './compileFx.ts'
import {effectText} from './battleFx.ts'
import {collectLinks,type LinkGroup} from './synergy.ts'
import {targetKey,allTargetRules} from './constraints.ts'
import {displayId,type Card,type Work} from './cards.ts'
import {mappedSkill,instructions} from './battle.ts'
import {energyFor,evidenceFor,textClauses} from './evidence.ts'
import {norm,semanticSteps,splitTrigger,safeKeywords,type Operation,type SemanticContext} from './semantics.ts'
export type {Operation} from './semantics.ts'

const terms:[string,RegExp][]=[
  ['检索',/检索|搜索|查看.{0,10}(?:牌[库组]|顶|张)|牌[库组]顶.{0,10}(?:加入|取)|search|サーチ/i],
  ['抽牌',/(?<!不能|不得|无法|不可|禁止)抽\s*(?:取|[一二三四\d]|卡|牌)|draw|枚引/i],
  ['回收',/回收|复活|(?:从|将|选择|取回)(?:己方|自己)?场外[^。;]{0,35}(?:取|加入|手牌|登场)|场外[^。;]{0,18}加入手牌|弃牌.{0,30}(?:回|同伴|加入)|discard pile/i],
  ['弃牌',/弃置|丢弃|舍弃|手牌.{0,10}场外|discard (?!pile)/i],
  ['堆墓',/牌[库组].{0,16}(?:场外|弃牌区)|堆墓|mill\b/i],
  ['展开',/(?:从|将|让|令).{0,26}手牌.{0,46}登场|额外登场|直接登场|特殊召唤|play .{0,22}from your hand/i],
  ['充能',/充能|(?:获得|恢复|额外|补充).{0,10}(?:能量|能源|AP)|增加产能|gain.{0,8}energy|charge/i],
  ['压制',/压制|击退|狙击|破坏|消灭|(?:敌方|对手|对方|使其|令其|令目标|让其)[^。;]{0,36}(?<!不|不会|不能|无法)退场(?!时)|退场[^。;]{0,20}敌方|destroy|remove enemy/i],
  ['削弱',/削弱|BP\s*[-－−]|降低|减少.{0,10}战力|weaken/i],
  ['控场',/(?:对手|对方).{0,35}休息|敌方.{0,35}休息|不能.{0,6}(?:恢复|激活|防御|攻击)|无法(?:防御|攻击)|stun/i],
  ['强化',/强化|提升|增幅|BP\s*\+|增加.{0,10}战力|boost/i],
  ['支援',/支援|相邻|援护|support|adjacent/i],
  ['防守',/护盾|驻守|守护|防御|防守|不(?:会)?退场|防止|代替|代为|shield|guard/i],
  ['突袭',/突袭|レイド|\braid\b/i],
  ['换位',/移动至|换位|移至|交换位置|阶梯|^移动$|swap/i],
  ['激活',/激活|恢复活动|置为活动|转为活动|set active/i],
  ['爆发',/冲击(?!无效)|伤害|二次攻击|多次攻击|impact/i],
  ['联动',/联动|同队|同伴|特征[:：]|关联|combo|ally/i],
]
const timing:[string,RegExp][]=[
 ['登场时',/登场时|登场后|入场时|登場時|on play|when played/i],['攻击结束',/攻击结束|攻击后/],
 ['攻击时',/攻击时|发动攻击|宣言攻击|进攻时|on attack|attacking/i],['退场时',/退场时|离场时|退场后|on leave/i],
 ['防御时',/防御时|阻挡时|格挡时|when blocking/i],['启动主要',/启动主要|主要阶段|启动[，,]|发动主要|activate[: ]*main/i],
 ['移动时',/移动时|移至.{0,10}时|退至.{0,10}时/],['己方回合',/己方回合|自己(?:的)?回合|your turn/i],
 ['对方回合',/对(?:手|方)(?:的)?回合|敌方回合/],['回合开始',/回合开始时/],['回合结束',/回合结束时|结束阶段/],
]
const parse=(text:string,dict:[string,RegExp][])=>dict.filter(([,r])=>r.test(text)).map(([t])=>t)
const collect=(text:string,rule:RegExp)=>[...new Set(Array.from(text.matchAll(rule),m=>(m[1]||m[0]).trim()).filter(Boolean))]
const unique=(items:string[])=>[...new Set(items)]
export type Clause={
 text:string;when:string[];requires:string[];price:string[];targets:string[];outcomes:string[];values:string[];limits:string[];operations:Operation[];review:boolean
}
export function extractClause(text:string,ctx:SemanticContext={}):Clause{
  const s=norm(text)
  const when=parse(s,timing)
  const requires=unique([
    ...collect(s,/(?:若|如果|假如|当|只要|仅当|条件[:：]|如有|每有|在场上有|if\s+)([^,，。;；]{1,64})/ig),
    ...collect(s,/((?:位于|在|处于)(?:己方|自己|我方)?(?:的)?(?:前线|后排|能量线|能源线|能量区|场上|前排)(?:时|期间|上时))/g),
    ...collect(s,/((?:移除区|场外|弃牌区|手牌|场上)(?:牌数|数量|卡牌|的卡片数量|的卡牌|有|存在|累计|为|达到|不|仅|达|里|中|\s){0,8}(?:至少|超过|以上|以下|达到|不多于|不超过|满)\s*\d*\s*张?)/g),
    ...collect(s,/((?:满|达到|累计)\s*\d+\s*(?:张|个|次|点))/g),
    ...collect(s,/((?:己方|自己|我方|场上|敌方|对方)[^,。;]{0,50}(?:有|存在)[^,。;]{1,35}时)/g),
    ...collect(s,/((?:\d+|一|两|三)\s*(?:张|名|个)以上)/g),
  ])
  const {operations,outcomes,review,context}=semanticSteps(text,ctx)
  ctx.owner=context.owner;ctx.prior=context.prior;ctx.activation=context.activation
  const price=unique([
    ...operations.filter(o=>o.phase==='代价'&&o.owner==='己方'&&!o.negated).map(o=>o.text),
    ...(!operations.length?collect(s,/(?:额外代价|代价|支付条件|cost)[:：]\s*([^,。;】]{1,50})/ig):[]),
  ])
  const targets=unique([...collect(s.replace(/自身休息并/g,'自身,并').replace(/任意顺序/g,''),/((?:敌方|对方|对手|己方|自己|我方|自身|本卡|这张卡|相邻战线|同队|同伴|所有|其他|自身以外|任意|target |your |opponent)[^，,;。]{0,29}?(?:角色卡?|单位|同伴|战线|前线|卡牌|角色牌|卡片|事件卡|手牌|牌库|场地|场外|场上|能源线|能量线|弃牌|allies|character)|自身|相邻战线|同队|同伴|敌方|对手|己方)/ig),
    ...collect(s,/([〈《「『][^〉》」』]{1,45}[〉》」』]|\[(?:特征|特徴)[:：][^\]]{1,50}\]|(?:最多|至多)?\s*\d+\s*(?:名|个|张)(?:角色|同伴|单位|事件卡|手牌|场地))/g)])
  const limits=collect(s,/((?:每|一|1)(?:个)?(?:回合|轮|局|场|次战斗)(?:中|内|限|仅|最多|可|发动|启动|使用|\s)*[一两二三\d]\s*次?|本回合(?:内|中)?|这(?:一|个)回合|(?:直)?至下(?:一|个)?(?:己方|对方)?回合(?:开始|结束)|下轮|once per turn)/ig)
  const values=collect(s,/((?:至多|最多|至少|不超过|抽|弃|费用|需要|消耗|增加|冲击|伤害|战力|BP|AP)?\s*(?:[+-]\s*)?\d+(?:\s*(?:张|枚|名|人|个|费|点|次|AP|BP|以上|以下))?)/ig)
  return {text,when,requires,price,targets,outcomes,values,limits,operations,review}
}
function parseSections(text:string){
  const ctx:SemanticContext={}
  return text.split(/(?<=[。！？；;\n])|\s+\/\s+/).map(t=>t.trim()).filter(Boolean).map(t=>{
    // Only an explicit reference can inherit the previous sentence's target.
    if(!/^(?:本回合该|该|此目标|这些|其|它|选中的|所选|让其|使其|令其|将其|目标|下一次|下次)/.test(norm(t)))ctx.owner=undefined
    ctx.prior=''
    return extractClause(t,ctx)
  })
}
export function analyzeEffect(card:Card){
  const text=card.effect?.trim()||''
  const official=evidenceFor(card)
  const native=card.reviewed?undefined:official
  const {body,trigger:inlineTrigger}=native?{body:text,trigger:''}:splitTrigger(text)
  const checkedKeywords=safeKeywords(text,card.keywords)
  const keywords=checkedKeywords.join('、')
  const clauses=native?textClauses(body,native.body):parseSections(body)
  const operations=clauses.flatMap(c=>c.operations)
  const all=norm(body+' '+keywords)
  // Keywords are hints only when no source sentence is available.
  const roles=unique([...clauses.flatMap(c=>c.outcomes),...(!text&&!card.reviewed&&!native?parse(norm(keywords),terms):[])])
  if(native?.raid?.status==='exact'&&!roles.includes('突袭'))roles.push('突袭')
  const triggerText=card.extraTrigger||inlineTrigger
  const triggerClauses=native?textClauses(triggerText,native.life):parseSections(triggerText)
  const trigger={type:card.trigger,description:triggerText,operations:triggerClauses.flatMap(c=>c.operations),
    roles:unique(triggerClauses.flatMap(c=>c.outcomes)),review:triggerClauses.some(c=>c.review)}
  const cues=official||card.reviewed||text?[]:card.cues??[]
  const source=text?(card.reviewed?'中文简析':native?'官网原文':'导入原文'):card.reviewed||official?'无正文':cues.length?'索引线索':'仅参数'
  const names=collect(all,/[〈《「『“<]([^〉》」』”>]{1,65})[〉》」』”>]/g).filter(n=>!n.startsWith('特征'))
  const traits=collect(all,/(?:特征|特徴)\s*[:：]\s*([^\]】〉》」,，。]{1,45})/g)
  const when=unique([...clauses.flatMap(c=>c.when),...(native?[]:parse(norm(keywords),timing)),...parse(cues.join('、'),timing)])
  const conditions=unique(clauses.flatMap(x=>x.requires))
  const costs=unique(clauses.flatMap(x=>x.price))
  const limits=unique(clauses.flatMap(x=>x.limits))
  const targets=unique(clauses.flatMap(x=>x.targets))
  const cautions:string[]=[]
  if(official?.review.length)cautions.push('待复核　'+official.review.join('、'))
  if(cues.length){
    cautions.push('官网检索词可能出现在正文、条件或触发栏。请点官网原文核对对象与时机。')
    const extras:[RegExp,string][]=[[/弃 1 张/,'弃牌'],[/抽 [12] 张/,'抽牌'],[/激活登场|休息登场/,'展开'],[/牌库顶|牌库底/,'牌库操作'],[/返回手牌/,'返回手牌'],[/BP 下降/,'削弱'],[/从己方场外/,'场外利用']]
    for(const [pattern,role] of extras)if(!roles.includes(role)&&cues.some(v=>pattern.test(v)))roles.push(role)
  }
  if(source==='仅参数')cautions.push('缺少完整效果文本，仅按卡表关键词标记。')
  if(operations.some(o=>o.review))cautions.push('有操作的归属、先后或代价需要核对，请按原文确认。')
  if(trigger.review)cautions.push('触发效果含待确认的操作，已与正文分开记录。')
  if(inlineTrigger&&card.extraTrigger&&inlineTrigger!==card.extraTrigger)cautions.push('正文内嵌触发与单列说明不同，暂以单列说明为准。')
  if(operations.some(o=>o.phase==='结算'&&o.direction==='不利'))cautions.push('含己方损失或对方获益，未计入己方功能标签。')
  if(operations.some(o=>o.negated))cautions.push('有限制或否定语句，请核对适用对象与持续时间。')
  if(/否则|改为|代替|选择.{0,7}项|二选一|或是|而非|若如此|若成功|改成|依次|每有|以此|则改|不再|改作|以下效果|替代|取而代之/.test(all))cautions.push('包含分支、替代或计数条件，按文本逐项确认。')
  if(!native&&body&&clauses.some(c=>!c.operations.length&&!c.when.length&&!c.price.length))cautions.push('部分语句未识别功能标签，已保留原文。')
  if(!roles.length){
    if(card.kind==='角色'&&card.gen>0&&card.cost<=1)roles.push('产能')
    else if(card.kind==='角色'&&card.bp>=4000)roles.push('高战力')
    else roles.push('基础')
  }
  // Evidence is keyed by object identity. Use exactly the same card as
  // the battle snapshot. Imports already normalize keywords at ingestion.
  const skill=mappedSkill(card)
  return {source,roles,cues,rules:native?[]:allTargetRules(body),names:unique(names),traits:unique(traits),text,keywords:card.keywords,when,conditions,costs,limits,targets,clauses,
    supply:energyFor(card),trigger,operations,review:cautions.length>0,cautions,practice:{skill,rule:instructions[skill]}}
}
export type EffectModel=ReturnType<typeof analyzeEffect>
const cache=new WeakMap<Card,EffectModel>()
export function cardModel(card:Card){
  if(!cache.has(card))cache.set(card,analyzeEffect(card))
  return cache.get(card)!
}
export type Relation={target:Card;reason:string;score:number}
type Index={byName:Map<string,Card[]>;byTrait:Map<string,Card[]>;byFee:Map<string,number[]>;links:Map<Card,Relation[]>;groups:Map<Card,LinkGroup[]>}
const indexCache=new WeakMap<Work,Index>()
const feeClass=(c:Card)=>[c.kind,c.cost,c.ap].join('-')
export function indexWork(w:Work){
  if(indexCache.has(w))return indexCache.get(w)!
  const idx:Index={byName:new Map(),byTrait:new Map(),byFee:new Map(),links:new Map(),groups:new Map()}
  function push<T>(map:Map<string,T[]>,key:string,c:T){
    if(!map.has(key))map.set(key,[])
    map.get(key)!.push(c)
  }
  for(const c of w.cards){
    for(const n of new Set([c.name,c.original].map(targetKey)))push(idx.byName,n,c)
    for(const t of c.traits)push(idx.byTrait,targetKey(t),c)
    if(c.bp)push(idx.byFee,feeClass(c),c.bp)
    idx.links.set(c,[])
  }
  idx.byFee.forEach(arr=>arr.sort((a,b)=>a-b))
  const link=(from:Card,to:Card,reason:string,score:number)=>{
    if(from===to)return
    const rel=idx.links.get(from)!
    if(rel.length>55||rel.some(r=>r.target===to))return
    rel.push({target:to,reason,score})
  }
  for(const c of w.cards){
    const m=cardModel(c)
    const groups=collectLinks(w,c,m,idx)
    idx.groups.set(c,groups)
    for(const g of groups)if(!g.truncated)for(const alt of g.targets.slice(0,36)){
      link(c,alt,g.kind+' · '+g.reason,g.score)
      link(alt,c,'可配合其'+g.kind+' · '+g.reason,g.score*.8)
    }
  }
  indexCache.set(w,idx)
  return idx
}
export function relations(w:Work,c:Card){
  const idx=indexWork(w),data=idx.links.get(c)||[]
  const options=[...data]
  return options.sort((a,b)=>b.score-a.score||Number(a.target.color!==c.color)-Number(b.target.color!==c.color)||a.target.cost-b.target.cost||a.target.id.localeCompare(b.target.id)).slice(0,12)
}
export function compareCard(w:Work,c:Card){
  const list=indexWork(w).byFee.get(feeClass(c))||[],n=list.length
  const median=n?(list[Math.floor(n/2)]+list[Math.floor((n-1)/2)])/2:0
  return {count:n,median,bpDifference:n&&c.bp?c.bp-median:null}
}
export function snapshot(w:Work,c:Card){
  const fx=compileFx(c,w.cards.filter(x=>x.kind!=='AP'))
  const battle=fx.length?effectText({skill:mappedSkill(c),fx}):'使用基础技能'
  return {id:displayId(c),name:c.name,type:c.kind,color:c.color,energy:c.cost,ap:c.ap,bp:c.bp,output:c.gen,attributes:c.traits,stock:c.stock,maxCopies:c.maxCopies,group:c.group,
    ...cardModel(c),battle,officialText:evidenceFor(c),comparison:compareCard(w,c),related:relations(w,c).map(r=>({id:displayId(r.target),name:r.target.name,reason:r.reason}))}
}
