import {qualifies,targetRules} from './constraints.ts'
import {clean,displayId,type Card,type Work} from './cards.ts'
import {mappedSkill,instructions} from './battle.ts'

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
const norm=(raw:string)=>raw.normalize('NFKC').replace(/場/g,'场').replace(/張/g,'张').replace(/對/g,'对').replace(/發/g,'发').replace(/動/g,'动').replace(/開/g,'开').replace(/擊/g,'击').replace(/減/g,'减').replace(/強/g,'强').replace(/襲/g,'袭').replace(/術/g,'术').replace(/為/g,'为').replace(/於/g,'于').replace(/捨/g,'舍').replace(/庫/g,'库').replace(/棄/g,'弃').replace(/禦/g,'御').replace(/戰/g,'战').replace(/時/g,'时').replace(/員/g,'员').replace(/徵/g,'征').replace(/檢/g,'检').replace(/選/g,'选').replace(/無/g,'无').replace(/離/g,'离').replace(/與/g,'与').replace(/數/g,'数').replace(/費/g,'费').replace(/達/g,'达').replace(/連/g,'连').replace(/增/g,'增').replace(/獲/g,'获').replace(/傷/g,'伤').replace(/護/g,'护').replace(/讓/g,'让').replace(/\s+/g,' ')
export type Clause={
 text:string;when:string[];requires:string[];price:string[];targets:string[];outcomes:string[];values:string[];limits:string[]
}
export function extractClause(text:string):Clause{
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
  const price=unique([
    ...collect(s,/(?:额外代价|费用|代价|支付条件|cost)[:：]\s*([^,。;】]{1,50})/ig),
    ...collect(s.replace(/消耗\s*\d+\s*AP\s*的/ig,''),/((?:消耗|支付|花费|移除|弃置|舍弃|丢弃|discard |pay )\s*(?:己方|自己|手中|自身|这张牌)?\s*(?:\d+|一|二|两|三|X)\s*(?:点能量|能量|点能源|能源|点AP|AP|张手牌|张牌|张卡|个指示物|cards?))/ig),
    ...collect(s,/((?:使|将|让|令)?(?:自身|自己|此卡|这张卡|本卡|己方[^,;。]{0,24}?)休息|(?:将|令)?\s*\d+\s*张手牌(?:置于|送至|放至|放入)场外)/g)
  ])
  const targets=unique([...collect(s.replace(/自身休息并/g,'自身,并').replace(/任意顺序/g,''),/((?:敌方|对方|对手|己方|自己|我方|自身|本卡|这张卡|相邻战线|同队|同伴|所有|其他|自身以外|任意|target |your |opponent)[^，,;。]{0,29}?(?:角色卡?|单位|同伴|战线|前线|卡牌|角色牌|卡片|事件卡|手牌|牌库|场地|场外|场上|能源线|能量线|弃牌|allies|character)|自身|相邻战线|同队|同伴|敌方|对手|己方)/ig),
    ...collect(s,/([〈《「『][^〉》」』]{1,45}[〉》」』]|\[(?:特征|特徴)[:：][^\]]{1,50}\]|(?:最多|至多)?\s*\d+\s*(?:名|个|张)(?:角色|同伴|单位|事件卡|手牌|场地))/g)])
  const limits=collect(s,/((?:每|一|1)(?:个)?(?:回合|轮|局|场|次战斗)(?:中|内|限|仅|最多|可|发动|启动|使用|\s)*[一两二三\d]\s*次?|本回合(?:内|中)?|这(?:一|个)回合|(?:直)?至下(?:一|个)?(?:己方|对方)?回合(?:开始|结束)|下轮|once per turn)/ig)
  const values=collect(s,/((?:至多|最多|至少|不超过|抽|弃|费用|需要|消耗|增加|冲击|伤害|战力|BP|AP)?\s*(?:[+-]\s*)?\d+(?:\s*(?:张|枚|名|人|个|费|点|次|AP|BP|以上|以下))?)/ig)
  const outcomes=parse(s.replace(/不能激活|无法激活|不能恢复活动|无法恢复活动/g,'不可行动'),terms)
  return {text,when,requires,price,targets,outcomes,values,limits}
}
export function analyzeEffect(card:Card){
  const text=card.effect?.trim()||''
  const keywords=card.keywords.join('、')
  const clauses=text.split(/(?<=[。！？；;\n])|\s+\/\s+/).map(t=>t.trim()).filter(Boolean).map(extractClause)
  const all=norm(text+' '+keywords)
  const roles=unique([...clauses.flatMap(c=>c.outcomes),...parse(norm(keywords),terms)])
  if(roles.includes('压制')&&!clauses.some(x=>x.outcomes.includes('压制'))&&/不会退场|不能退场|不退场|退场时/.test(text))roles.splice(roles.indexOf('压制'),1)
  const cues=card.reviewed||text?[]:card.cues??[]
  const source=text?(card.reviewed?'中文简析':'导入原文'):card.reviewed?'无正文':cues.length?'索引线索':'仅参数'
  const names=collect(all,/[〈《「『“<]([^〉》」』”>]{1,65})[〉》」』”>]/g).filter(n=>!n.startsWith('特征'))
  const traits=collect(all,/(?:特征|特徴)\s*[:：]\s*([^\]】〉》」,，。]{1,45})/g)
  const when=unique([...clauses.flatMap(c=>c.when),...parse(norm(keywords),timing),...parse(cues.join('、'),timing)])
  const conditions=unique(clauses.flatMap(x=>x.requires))
  const costs=unique(clauses.flatMap(x=>x.price))
  const limits=unique(clauses.flatMap(x=>x.limits))
  const targets=unique(clauses.flatMap(x=>x.targets))
  const cautions:string[]=[]
  if(cues.length){
    cautions.push('官网检索词可能出现在正文、条件或触发栏。请点官网原文核对对象与时机。')
    const extras:[RegExp,string][]=[[/弃 1 张/,'弃牌'],[/抽 [12] 张/,'抽牌'],[/激活登场|休息登场/,'展开'],[/牌库顶|牌库底/,'牌库操作'],[/返回手牌/,'返回手牌'],[/BP 下降/,'削弱'],[/从己方场外/,'场外利用']]
    for(const [pattern,role] of extras)if(!roles.includes(role)&&cues.some(v=>pattern.test(v)))roles.push(role)
  }
  if(source==='仅参数')cautions.push('缺少完整效果文本，仅按卡表关键词标记。')
  if(clauses.some(c=>c.price.length))cautions.push('资源变动可能是发动代价，也可能属于结算结果，须按原文顺序核对。')
  if(/否则|改为|代替|选择.{0,7}项|二选一|或是|而非|若如此|若成功|改成|依次|每有|以此|则改|不再|改作|以下效果|替代|取而代之/.test(all))cautions.push('包含分支、替代或计数条件，按文本逐项确认。')
  if(text&&clauses.some(c=>!c.outcomes.length&&!c.when.length&&!c.price.length))cautions.push('部分语句未识别功能标签，已保留原文。')
  if(!roles.length){
    if(card.kind==='角色'&&card.gen>0&&card.cost<=1)roles.push('产能')
    else if(card.kind==='角色'&&card.bp>=4000)roles.push('高战力')
    else roles.push('基础')
  }
  const skill=mappedSkill(card)
  return {source,roles,cues,rules:targetRules(text),names:unique(names),traits:unique(traits),text,keywords:card.keywords,when,conditions,costs,limits,targets,clauses,
    trigger:{type:card.trigger,description:card.extraTrigger||''},cautions,practice:{skill,rule:instructions[skill]}}
}
export type EffectModel=ReturnType<typeof analyzeEffect>
const cache=new WeakMap<Card,EffectModel>()
export function cardModel(card:Card){
  if(!cache.has(card))cache.set(card,analyzeEffect(card))
  return cache.get(card)!
}
export type Relation={target:Card;reason:string;score:number}
type Index={byName:Map<string,Card[]>;byTrait:Map<string,Card[]>;byFee:Map<string,number[]>;links:Map<Card,Relation[]>}
const indexCache=new WeakMap<Work,Index>()
const feeClass=(c:Card)=>[c.kind,c.cost,c.ap].join('-')
export function indexWork(w:Work){
  if(indexCache.has(w))return indexCache.get(w)!
  const idx:Index={byName:new Map(),byTrait:new Map(),byFee:new Map(),links:new Map()}
  function push<T>(map:Map<string,T[]>,key:string,c:T){
    if(!map.has(key))map.set(key,[])
    map.get(key)!.push(c)
  }
  for(const c of w.cards){
    for(const n of new Set([c.name,c.original]))push(idx.byName,clean(n),c)
    for(const t of c.traits)push(idx.byTrait,clean(t),c)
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
    if(c.keywords.includes('突袭')||c.trigger==='RAID'||/^突袭/.test(m.text))for(const alt of (idx.byName.get(clean(c.name))||[]).slice(0,40)){
      if(alt.kind==='角色'&&alt.cost<c.cost){
        link(c,alt,'同名低费候选',4)
        link(alt,c,'同名突袭候选',3)
      }
    }
    for(const n of m.names)for(const alt of (idx.byName.get(clean(n))||[]).slice(0,32)){
      if(n!==c.name||!m.roles.includes('突袭')){link(c,alt,'效果提到〈'+n+'〉',5);link(alt,c,'被其效果点名',4)}
    }
    if(w.cards.length<=750)for(const req of m.rules)if(req.candidate&&req.tests.length>=2){
      const eligible=w.cards.filter(alt=>qualifies(alt,req))
      if(eligible.length<=16)for(const alt of eligible){
        link(c,alt,req.show,4.5);link(alt,c,'数值符合其目标要求',2.8)
      }
    }
    for(const t of m.traits)for(const alt of (idx.byTrait.get(clean(t))||[]).slice(0,36)){
      link(c,alt,'效果关联「'+t+'」',3);link(alt,c,'特征符合其效果',2)
    }
  }
  indexCache.set(w,idx)
  return idx
}
export function relations(w:Work,c:Card){
  const idx=indexWork(w),data=idx.links.get(c)||[]
  const options=[...data]
  const m=cardModel(c)
  if(options.length<8)for(const tag of c.traits){
    const choices=idx.byTrait.get(clean(tag))||[]
    for(const alt of choices.slice(0,120)){
      if(alt===c||alt.color!==c.color||options.some(s=>s.target===alt))continue
      const n=cardModel(alt)
      const tools=m.roles.includes('回收')&&n.roles.some(t=>t==='弃牌'||t==='堆墓')||n.roles.includes('回收')&&m.roles.some(t=>t==='弃牌'||t==='堆墓')
      const search=m.roles.includes('检索')||n.roles.includes('检索')
      const curve=alt.cost<=1&&alt.gen&&c.cost>=4
      if(tools||search||curve)options.push({target:alt,reason:(tools?'回收与弃牌':search?'检索、同特征':'低费产能')+' · '+tag,score:tools?2.5:search?1.4:1})
      if(options.length>22)break
    }
  }
  return options.sort((a,b)=>b.score-a.score||Number(a.target.color!==c.color)-Number(b.target.color!==c.color)||a.target.cost-b.target.cost||a.target.id.localeCompare(b.target.id)).slice(0,12)
}
export function compareCard(w:Work,c:Card){
  const list=indexWork(w).byFee.get(feeClass(c))||[],n=list.length
  const median=n?(list[Math.floor(n/2)]+list[Math.floor((n-1)/2)])/2:0
  return {count:n,median,bpDifference:n&&c.bp?c.bp-median:null}
}
export function snapshot(w:Work,c:Card){
  return {id:displayId(c),name:c.name,type:c.kind,color:c.color,energy:c.cost,ap:c.ap,bp:c.bp,output:c.gen,attributes:c.traits,stock:c.stock,maxCopies:c.maxCopies,group:c.group,
    ...cardModel(c),comparison:compareCard(w,c),related:relations(w,c).map(r=>({id:displayId(r.target),name:r.target.name,reason:r.reason}))}
}
