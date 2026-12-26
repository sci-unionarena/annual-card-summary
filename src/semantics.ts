// Small, conservative rule parser. A label describes a useful effect only when
// the action, the affected side and its polarity agree. All operations, including
// counterexamples, remain in the report so readers can audit the unmodified text.
export type Owner='己方'|'对方'|'双方'|'未明'
export type Operation={
  text:string;owner:Owner;kind:string;phase:'代价'|'条件'|'结算'|'限制'
  direction:'收益'|'代价'|'不利'|'中性'|'未知'
  optional:boolean;negated:boolean;review:boolean
}
export type SemanticContext={owner?:Owner;prior?:string;activation?:boolean}
const variants:Record<string,string>={
"場":"场","張":"张","對":"对","發":"发","動":"动","開":"开","擊":"击","減":"减","強":"强","襲":"袭","術":"术","為":"为","於":"于","捨":"舍","庫":"库","棄":"弃","禦":"御","戰":"战","時":"时","員":"员","徵":"征","檢":"检","選":"选","無":"无","離":"离","與":"与","數":"数","費":"费","達":"达","連":"连","獲":"获","傷":"伤","護":"护","讓":"让","組":"组","應":"应","觸":"触","轉":"转","線":"线","區":"区","價":"价","啟":"启","條":"条","僅":"仅","後":"后","滿":"满","將":"将","這":"这","從":"从","敵":"敌","雙":"双","該":"该","個":"个","擇":"择","復":"复","補":"补","衝":"冲","額":"额","擁":"拥","屬":"属","壞":"坏","壓":"压","並":"并","換":"换","隻":"只","別":"别","敗":"败","種":"种","複":"复","狀":"状","態":"态","凍":"冻","結":"结","暫":"暂","喪":"丧","夠":"够","帶":"带","響":"响","會":"会","須":"须","繳":"缴","剛":"刚","丟":"丢","備":"备","兩":"两","來":"来","尋":"寻","顯":"显","還":"还","產":"产","廢":"废","滅":"灭","鄰":"邻","實":"实","過":"过","繼":"继","擋":"挡","偵":"侦","視":"视","點":"点"
}
export const norm=(raw:string)=>raw.normalize('NFKC').replace(/[\u3400-\u9fff]/g,c=>variants[c]||c).replace(/\s+/g,' ').replace(/(?<=\d),(?=\d{3}(?!\d))/g,'')
const distinct=(s:string[])=>[...new Set(s)]
// An inline trigger starts its own section. A reference to a trigger inside
// another ability ("展示一张拥有【特殊触发】的牌") must stay in the main text.
export function splitTrigger(raw:string){
  const m=/(?:^|[。；;.!！？\n]|\/\s*|(?=[【\[]\s*(?:触发|觸發|trigger)))\s*((?:[【\[]\s*(?:触发|觸發|trigger)(?:效果|说明|說明|文本|区|區)?(?:\s*[:：]\s*[^】\]]{1,20})?[】\]]|(?:触发|觸發|trigger)(?:效果|说明|說明|文本|区|區)?\s*[:：])\s*)/i.exec(raw)
  if(!m)return {body:raw,trigger:''}
  const marker=m[1]
  const start=m.index+m[0].length
  const prefix=marker.match(/[:：]\s*([^】\]]+)[】\]]/)
  return {body:raw.slice(0,start-marker.length).trim().replace(/\/$/,'').trim(),trigger:((prefix?.[1]||'')+' '+raw.slice(start)).trim()}
}
const verbs:[string,RegExp][]=[
  ['抽牌',/抽\s*(?:取|[一两二三四五六七八九十几X\d]|卡|牌|至|到|等同|最多|至多|相同|任意|等量|与|对应)|\bdraws?\b|ドロー|枚引/i],
  ['检索',/检索|搜索|搜寻|查看.{0,14}(?:牌[库组]|顶|张)|(?:牌库|卡组)顶.{0,20}(?:加入|取回)|\bsearch(?:es)?\b|サーチ/i],
  ['回收',/回收|复活|(?:场外|弃牌区|弃牌堆|墓地)(?![有为])[^,;。]{0,65}(?:取回|拿回|回到|返回手牌|加入手牌|收回手牌|登场|放回手牌|复活)|(?:取回|复活)(?:己方|自己)?场外|弃牌.{0,15}(?:回|同伴|加入)|discard pile.{0,30}(?:hand|field)/i],
  ['入手',/加入(?:己方|自己|我方)?手牌|加到手牌|拿到手牌|加至手牌/],
  ['弃牌',/弃置|弃掉|舍弃|丢弃|弃\s*(?:[一二三两四五六七八九十X\d]|手牌|牌(?!区|堆)|卡)|手牌[^,;。]{0,15}(?:置于|放置|放在|置入|送至|放至|放入|丢到|置到|移至|送入|送到)(?:于|到|在)?(?:自己|己方)?(?:场外|弃牌区|弃牌堆)|\bdiscards?\b(?!\s+pile)/i],
  ['堆墓',/(?:牌[库组]|卡组).{0,15}(?:场外|弃牌区)|堆墓|mill\b/i],
  ['展开',/(?:手牌|手中)[^,;。]{0,80}(?:登场|出场|召唤)(?!时)|额外登场|直接登场|特殊召唤|play .{0,22}from your hand/i],
  ['充能',/充能|(?:获得|恢复|额外产生|增加|补充|提供|加上)\s*(?:\d+|[一两二三四五])?\s*(?:点|个)?(?:[红蓝紫绿黄]色)?\s*(?:能量|能源|AP)|产能\s*[+增]|(?:能量|能源|AP).{0,4}(?:增加|恢复)|gain.{0,8}energy|\bcharge\b/i],
  ['支付',/(?:支付|花费|消耗|扣除|交付|缴付|pay\s*)\s*(?:[一两二三四五六七八九十X\d]+)\s*(?:点|个)?\s*(?:能量|能源|AP|行动点|指示物|energy)(?!\s*(?:的|以下|以上|以内|角色|及以下|[红蓝紫绿黄]色))|支付\s*AP\s*\d+|AP\s*\d+\s*支付/i],
  ['退场',/退场|离场|击退|破坏|消灭|摧毁|被移除|移出游戏|驱逐|\bdestroy(?:s)?\b|remove enemy/i],
  ['压制',/压制|狙击|干扰|除去/i],
  ['削弱',/削弱|(?:BP|战力|攻击力)\s*(?:[-－−﹣]|降低|减少|下降)|降低|减少.{0,7}(?:战力|BP)|减去.{0,8}(?:战力|BP)|weaken/i],
  ['强化',/强化|提升|增幅|(?:BP|战力|攻击力|power)\s*(?:\+|增加|提高)|增加.{0,7}(?:战力|BP)|提高.{0,7}(?:战力|BP)|boost/i],
  ['休息',/休息|横置|冻结|昏迷|stun|\brest\b/i],
  ['激活',/激活|恢复活动|(?:置|改|转|变)为活动|重置|set active/i],
  ['支援',/支援|相邻|援护|support|adjacent/i],
  ['防守',/护盾|驻守|守护|防守|二次防御|双重防御|冲击无效|不受[^,;。]{0,18}(?:影响|选中)|防止|代为|减免伤害|保留战力|\b(?:shield|guard)\b/i],
  ['突袭',/突袭(?!底牌|来源|素材)|レイド|\braid\b/i],
  ['换位',/移动至|换位|移至|交换位置|阶梯|^移动$|swap/i],
  ['爆发',/冲击(?!无效)|(?:造成|获得|得|具有|赋予|给予|提供).{0,6}伤害|伤害\s*[(+]?\s*\d+|二次攻击|双重攻击|多次攻击|impact/i],
  ['联动',/联动|同队|同伴|关联|combo|ally/i],
  ['进攻',/(?:不[可得能]|不能再|无法|禁止|必须|不可再)(?:进行|发起)?攻击/],
  ['防御',/(?:不[可得能]|不能再|无法|禁止|不可再)(?:进行)?防御/],
  ['回手',/收回手牌|退回手牌|返回手牌|回到手牌|放回手牌|弹回手牌|送回手牌|return.+hand/i],
  ['移除',/置入移除区|放入移除区|放置在移除区|移到移除区|移至移除区|移除\s*[一两二三四五六七八九十X\d]/i],
]
const side=/(?:己方|我方|我军|自己|本方|本卡|自身|此卡|本角色|这张(?:卡|牌|角色)|此角色|your(?:self)?\b|\byou\b)|(?:对方|对手|敌方|敌人|敌军|敌手|敌对|opponent(?:'s)?|enemy)|(?:双方|各自|所有玩家|每位玩家|每名玩家|both players|each player)/gi
const resolveSide=(s:string):Owner|undefined=>{
  const filtered=s.replace(/(?:(?:下一?个?|本|这次)?(?:对方|对手|敌方|己方|我方|自己)(?:的)?回合(?:开始|结束|内|中|时)?|(?:对方|对手|敌方)(?:的)?(?:效果|卡牌效果|技能|角色的效果)|(?:对方|对手|敌方)(?:的)?(?:攻击|防御)阶段)/g,'')
  const list=Array.from(filtered.matchAll(side),m=>m[0])
  if(!list.length)return
  if(list.length>1&&/(?:对方|对手|敌方|opponent).{0,12}(?:自身|自己)/i.test(filtered)&&!/(?:己方|我方|本方)/.test(filtered))return '对方'
  const last=list.at(-1)!
  if(/^(?:双方|各自|所有玩家|每[位名]玩家|both|each)/i.test(last))return '双方'
  return /^(?:对|敌|opponent|enemy)/i.test(last)?'对方':'己方'
}
const negation=/(?:不能|不会|不可|不得|无法|不再|不准|不允许|禁止|不许|不可以|没有|不必|无需|不需|免于|不受|不被|失去|不进行|未能|并未|免除|取消|阻止|避免|防止|不让|不令|不能够|未被|不因|不应|未曾|不(?!超过|足|死|低于|满|多于|少于|足以)|\bcannot\b|can['’]t|may not|does not|do not|must not|won't)[^,;。]{0,18}$/i
const priceCue=/支付|额外代价|作为.{0,6}(?:费用|代价)|作为.{0,4}成本|需(?:要)?(?:先)?(?:弃|舍弃|丢弃|支付|消耗|将|让|令|使)|才(?:能|可)(?:发动|启动|使用)|以此为代价|以(?:下|上)代价|发动费用|作为消耗|作为代价|pay\b|cost\b/i
const eligibility=/^(?:当|若|如若|如果|假如|每当|仅当|只要|仅限|只限|仅在|条件|若是|每有|if\b|when\b|whenever\b)/i
const conditionalSuffix=/(?:的?时候|时|后才|的场合|才能使用|才可发动|作为条件|为条件|期间|的情况下)/
const optionalCue=/(?:^|[^不无])(?:可(?:以|选择)?|选择性|允许|自由选择|最多|至多|任意数量|或者|任选)|\bmay\b|up to/i
const costKinds=new Set(['支付','弃牌','休息','退场','回手','移除','堆墓'])
const harm=new Set(['支付','退场','休息','弃牌','移除','削弱','回手'])
const timed=/^(?:[【\[])?(?:登场时|登场后|攻击时|攻击后|防御时|退场时|离场时|退场后|移动时|启动主要|对方回合|自己回合|己方回合|我方回合|每回合\s*\d+|on play|when played)[】\]]?$/i

function scopedText(s:string){
  // Do not turn words in a card name or trait into actions.
  return norm(s).replace(/[〈《<][^〉》>]{1,130}[〉》>]|(?:【|\[)(?:特征|特徴)[:：][^】\]]{0,130}[】\]]/g,'◆')
}
function splitParts(raw:string){
  const parts=raw.replace(/(?<=\d)[,，](?=\d{3}(?!\d))/g,'')
    .split(/[,，。；;！？!\n]|(?<=】)|(?=【)|(?<=\])|(?=\[)|(?<!不|无法|無法|不可|不能|禁止|不得|不许|不允許|不允许|未能|不准|不可以|不会|不会再|不需要|无需|未)(?=然后|然後|随后|隨後|接着|接著|并且|並且|并(?!且)|並(?!且)|且(?:我方|己方|对手|对方|敌方)|再(?:将|將|弃|抽|让|令|使|支付)|(?:然)?而(?:对方|敌方|对手|己方|我方))|(?<=(?:时|時|后|後))(?=(?:我方|己方|對手|对手|对方|敵方|敌方|可?抽|可?将|可?讓|可?让|令|使|获得|獲得))|(?<=则|則)(?=.)/u)
    .map(t=>t.trim()).filter(Boolean)
  return parts
}
function isCondition(s:string,verb:string,end:number){
  if(/^(?:退场时|退场后|离场时|离场后)/.test(s)&&verb==='退场')return true
  if(/^(?:若|如果|当|条件|假如|仅限|每当|每有|只要|仅当|if\b|when\b)/i.test(s)&&!/[时后则]/.test(s.slice(0,end).replace(/(?:这|此|届)时/g,'')))return true
  if(/(?:退场|休息|抽牌|激活|离场|弃牌|弃置|登场|突袭|防御|攻击|抽.{1,7}张|弃置.{1,7}张|抽.{1,7}张牌)(?:时|后才|后可以|之后|的场合)/.test(s)&&conditionalSuffix.test(s.slice(end)))return true
  if(verb==='休息'&&/(?:有|每|存在|处于|没有|为|是|当|若|数量).{0,14}休息(?:状态)?(?:的)?(?:角色|卡|单位|同伴|人物|状态|时|数|牌)|休息(?:状态)?(?:的)?(?:角色|卡|单位|同伴|人物|状态|数|牌)|休息[的]?[一两\d]+[个张名]|处于休息|休息.{0,6}(?:的数量|以上时|以下时)/.test(s)&&!/休息(?:登场|出场)/.test(s))return true
  if(verb==='休息'&&/^(?:敌方|对方|对手)(?:的)?(?:角色|前线|场上|所有|全部|人物|单位|这名|玩家|中|目前|已|为|是|有|在|处于|\d|名|\s)*休息(?:状态)?$/.test(s))return true
  if(verb==='回手'&&/^(?:时|后)/.test(s.slice(end)))return true
  if(verb==='爆发'&&/(?:具有|拥有|具备|持有)伤害\s*[\d +]+(?:或.{0,12})?的角色/.test(s))return true
  if(verb==='防守'&&/(?:具有|拥有|具备|持有).{0,8}(?:二次防御|双重防御)的角色/.test(s))return true
  if(verb==='激活'&&/激活(?:状态)?的(?:[一二三两0-9]\s*[个名张]?)?(?:角色|同伴|卡|单位)|(?:具有|令|让|使|将|位于|处于).{0,20}激活(?:状态)?(?:的.{0,6}|角色)休息/.test(s))return true
  if(verb==='激活'&&/(?:处于|为|是|有|每|选择|选中|选|令|使|让|若|当|己方|对方|敌方|对手).{0,20}激活(?:状态)?(?:的)?(?:角色|单位|同伴|人物|时|卡|牌|状态)|激活状态的|激活的角色/.test(s)&&!/(?:令|使|让|将|转为|以|恢复|变为|置为)激活状态(?:登场)?|^激活/.test(s))return true
  if(verb==='爆发'&&/(?:受到|承受|遭受|抵消|防止|防御|已有|拥有|具有).{0,7}伤害(?:\s*[+]?\s*\d+)?(?:的|时|而)|伤害.{0,6}时/.test(s))return true
  if(verb==='突袭'&&/(?:带有?|具有|拥有|持有|带有|具备|带着)突袭(?:能力)?的|突袭(?:底牌|素材|来源)|突袭时/.test(s))return true
  if(verb==='退场'&&/(?:【|^)(?:退场时|离场时|退场后)|(?:将|即将|若|每当|因|当).{0,30}退场(?:时|的|，|$)/.test(s)&&!/(?:使|令|让|将)[^,。]{0,28}退场$/.test(s))return true
  if(verb==='休息'&&/^(?:敌方|对方|对手)(?:场上)?(?:有|已有|存在).{0,28}休息/.test(s))return true
  if(verb==='休息'&&/(?:以|为)?休息(?:状态)?(?:在.{0,10})?登场/.test(s))return true
  return false
}

function classify(kind:string,owner:Owner,phase:Operation['phase'],negated:boolean):Operation['direction']{
  if(phase==='条件'||owner==='双方')return '中性'
  if(owner==='未明')return '未知'
  if(phase==='代价')return owner==='己方'?'代价':'中性'
  if(kind==='堆墓'||kind==='移除'&&owner==='己方')return '中性'
  const harmful=harm.has(kind)
  const beneficial=(owner==='己方')!==harmful
  return beneficial!==negated?'收益':'不利'
}
export function operationRole(op:Operation):string|undefined{
  if(op.direction!=='收益'||op.phase==='条件'||op.phase==='代价')return
  if(op.negated){
    if(op.owner==='己方'&&['退场','削弱','休息','移除','回手'].includes(op.kind))return '防守'
    if(op.owner==='对方'&&['激活','抽牌','防御','进攻','换位','强化','检索','展开','回收','突袭','爆发'].includes(op.kind))return '控场'
    return
  }
  if(op.owner==='对方'){
    return ({'退场':'压制','休息':'控场','弃牌':'手牌干扰','回手':'压制','削弱':'削弱','移除':'压制'} as Record<string,string>)[op.kind]
  }
  if(op.owner==='己方')return op.kind
}
export function semanticSteps(text:string,context:SemanticContext={}){
  const operations:Operation[]=[]
  const segments=splitParts(text)
  let last=context.owner,prior=context.prior||'',explicitCost=false,activation=context.activation??false,resolved=false
  for(let j=0;j<segments.length;j++){
    const original=segments[j],src=scopedText(original)
    const s=src.replace(/^[【\[]|[】\]]$/g,'').trim()
    if(!s||s==='◆')continue
    if(/^(?:登场时|退场时|攻击时|防御时|阶段结束时)/.test(s))activation=false
    const next=scopedText(segments[j+1]||'')
    if(/^[【\[]/.test(src)&&/^(?:抽牌|抽卡|draw|获得|活动|active|final|color|special|raid|启动主要|退场时)$/i.test(s)&&next){
      if(s==='启动主要')activation=true
      if(s!=='退场时'&&s!=='突袭'){last=undefined;prior=s;continue}
    }
    if(/启动主要|^(?:启动|发动|主要阶段(?!结束|开始)|activate main|起動メイン)/i.test(s)){activation=true;resolved=false}
    if(/^(?:代价|发动代价|额外代价|支付条件|费用|cost)\s*:?/i.test(s)&&!/^费用\s*(?:\d|至少|至多|不超过)/.test(s))explicitCost=true
    if(/^(?:效果|结算|收益|结果|effect|result)[\s:]/i.test(s)||/^(?:效果|收益|结算)$/.test(s)){explicitCost=false;resolved=true}
    if(timed.test(s)&&!/(?:退场|离场)/.test(s)){prior=s;last=undefined;continue}
    const condition=eligibility.test(s)
    const aimed=resolveSide(s)
    const pieces=verbs.flatMap(([kind,re])=>{
      const hit=re.exec(s)
      return hit?[{kind,word:hit[0],at:hit.index,end:hit.index+hit[0].length}]:[]
    }).sort((a,b)=>a.at-b.at)
    if(!pieces.length){
      if(condition&&/\bif|当|若|如果/i.test(s))last=undefined
      else if(aimed)last=aimed
      prior=s
      continue
    }
    let hadAction=false
    for(const {kind,word,at,end} of pieces){
      const before=s.slice(0,at),after=s.slice(end)
      if(kind==='支付'&&/消耗/.test(word)&&(/(?:少|减|免|降低|更少)$/.test(before)||/(?:卡片|卡牌|费用|角色|单位|能量需求|手牌中|BP\s*\d+)/i.test(before)||/(?:的|人物|角色|费用|能力|牌库)/.test(next)))continue
      if(kind==='支付'&&/^(?:\s*(?:以下|以上|以内|的|[红蓝绿黄紫]色|[、且和及]|限制|条件|为))/.test(after)&&!/(?:支付|花费|pay\b)/i.test(word))continue
      if(kind==='弃牌'&&/(?:弃牌区|弃牌堆)/.test(word)&&!/手牌/.test(word))continue
      if((kind==='回手'||kind==='入手')&&pieces.some(x=>x.kind==='回收'))continue
      if(kind==='入手'&&/若有|加入手牌时|加入手牌后/.test(s))continue
      if(kind==='换位'&&/移至移除区/.test(s))continue
      if(kind==='强化'&&/(?:上限|范围|费用|能量|产能|张数|数量|所需|次数)$/.test(before))continue
      if(kind==='削弱'&&/(?:上限|范围|费用|能量|产能|张数|数量|所需|次数)$/.test(before))continue
      const conditionOnly=isCondition(s,kind,end)
      const banned=negation.test(before)||/^(?:无法|不能|禁止|不可|不得)/.test(word)||/^(?:\s*(?:无效|被取消|被禁止|被无效))/.test(after)||/(?:无法|不能|禁止|不可|不得)(?:置为|恢复|变为|转为)(?:活动|激活)/.test(word)
      const explicitlyOptional=optionalCue.test(before)||optionalCue.test(word)||optionalCue.test(after.slice(0,8))
      const hardCost=explicitCost||priceCue.test(s)||/^(?:才能|才可)(?:发动|使用|启动)/.test(next)
      const permission=/(?:或|若|可|任选)/.test(s)&&!banned
      const specificSide=resolveSide(before)||aimed
      const refers=/^(?:使其|让其|令其|其|该|这个|目标|指定|那|选中|上述|所选|这些|所选择|该线|该卡|此目标|他|她|将其|它|该名|当其|若其)|(?:其|该角色|该卡|目标|此目标|该牌|所选|所选择|那张|这名)/.test(s)
      const follows=!!last&&(/^(?:并|随后|然后|再|且|本回合|本轮|本次|直至|直到|下一次|下次|在这(?:个)?回合|使其|令其|其|让其|BP|战力|转为|置为|获得|不得|不能|无法)/i.test(s)||/选择|选定|指定|目标/.test(prior))
      let owner:Owner=specificSide||((refers||follows)?last:undefined)||
        ((refers||/^(?:选择|选定|指定|随机选|令|使|让)(?:[^,。]{0,55})(?:角色|玩家|单位|目标|名|个)/.test(s))?'未明':'己方')
      if(/\b(?:your|the)\s+opponent/i.test(s))owner='对方'
      if(/(?:自己|己方|我方|本卡|此卡|自身)[^,]{0,18}(?:被|不被|不受)(?:对方|敌方|对手)/.test(s))owner='己方'
      if(kind==='激活'&&/^(?:激活|恢复活动)自身/.test(s))owner='己方'
      if(!specificSide&&/^(?:抽|再抽|弃|再弃|并抽|让自身|自身|可抽)/.test(s)&&/^(?:若|如果|当|每当|在)/.test(prior))owner='己方'
      if(kind==='入手'&&/场外|弃牌堆|弃牌区/.test(prior)&&!specificSide)owner=last||'未明'
      if(!specificSide&&/^(?:不可|不能|无法|不得)(?:攻击|防御)$/.test(s)&&!last)owner='未明'
      if(/(?:与|和|跟)(?:自身|本卡|本角色|之|这张(?:角色卡?|卡片?)|该角色|自己)(?:进行|发生)?(?:战斗|对战|交战)的角色|(?:与|和|跟)(?:本卡|自身|该角色)战斗的对手/.test(s)&&/(?:失去|丧失|不再拥有)冲击/.test(s))owner='对方'
      if(/^(?:对方|敌方|对手).{0,18}(?:自身|自己)/.test(prior)&&/自己的/.test(s)&&last==='对方')owner='对方'
      const implicitCost=activation&&!resolved&&owner==='己方'&&costKinds.has(kind)&&!/阶段结束时|激活或休息|休息或激活/.test(s)
      const bracketPrice=src.startsWith('【')&&costKinds.has(kind)&&!conditionOnly&&!/时|后|触发|效果/.test(s)
      const phase:Operation['phase']=conditionOnly&&!/(?:才可|才能)(?:发动|启动|使用)/.test(s)?'条件':banned?'限制':
        (costKinds.has(kind)&&(hardCost||bracketPrice||implicitCost||kind==='支付'))?'代价':'结算'
      let direction=classify(kind,owner,phase,banned)
      if(kind==='进攻'&&/必须攻击/.test(s))direction='不利'
      if(kind==='弃牌'&&banned&&owner==='己方')direction='中性'
      if(kind==='爆发'&&/(?:受到|承受|吃到|遭受|减少|改为只受)/.test(before))direction='中性'
      const ambiguous=owner==='未明'||owner==='双方'||(phase==='代价'&&implicitCost&&!hardCost&&!bracketPrice)||
        (kind==='弃牌'&&phase==='结算'&&!resolved&&/^(?:则|可?抽|若|如果|然后|就|使|让|发动|获得)/.test(next))||
        (banned&&/(?:不能不|不得不|不会不|无法不|并非不能|不再不能|没有不能)/.test(before))
      if(ambiguous&&banned&&phase==='限制'&&owner!=='双方')direction='未知'
      operations.push({text:original,owner,kind,phase,direction,optional:explicitlyOptional||permission&&/^(?:或|任选)/.test(s),negated:banned,review:ambiguous})
      if(phase!=='条件'){
        hadAction=true
        if(phase==='结算'||phase==='限制'){resolved=true;explicitCost=false}
        last=owner
      }
    }
    if(!hadAction){
      if(condition||conditionalSuffix.test(s))last=undefined
      else if(aimed&&/(?:选|指定|决定|目标)/.test(s))last=aimed
    }
    prior=s
  }
  const outcomes=distinct(operations.map(operationRole).filter((x):x is string=>!!x))
  return {operations,outcomes,review:operations.some(o=>o.review),context:{owner:last,prior,activation:activation&&!resolved}}
}


const nameToTag:Record<string,string>={
  '抽牌':'抽卡','检索':'检索','回收':'回收','展开':'展开','充能':'充能','压制':'压制','削弱':'压制',
  '强化':'强化','控场':'控场','激活':'激活','支援':'支援','防守':'护盾','突袭':'突袭','换位':'移动','联动':'联动','手牌干扰':'手牌干扰',
}
export function semanticKeywords(raw:string):string[]{
  const {body}=splitTrigger(raw)
  const outcomes:string[]=[]
  let ctx:SemanticContext={}
  for(const sentence of body.split(/(?<=[。！？；;\n])|\s+\/\s+/)){
    if(!/^(?:本回合该|该|此目标|这些|其|它|选中的|所选|让其|使其|令其|将其|目标|下一次|下次)/.test(norm(sentence.trim())))ctx={}
    const result=semanticSteps(sentence,{owner:ctx.owner,activation:ctx.activation})
    ctx=result.context
    outcomes.push(...result.outcomes)
  }
  const concise=scopedText(body)
  const active=outcomes.map(role=>nameToTag[role]).filter(Boolean)
  if(outcomes.includes('爆发'))active.push(/冲击|impact/i.test(concise)?'冲击':/次攻击|双重攻击/.test(concise)?'二次攻击':'伤害')
  const timings:[string,RegExp][]=[
    ['退场时',/退场时|离场时/i],['登场时',/登场时|入场时|on play/i],
    ['攻击时',/攻击时|アタック时|attacking/i],['防御时',/防御时|格挡时|阻挡时/],['启动主要',/启动主要/],
  ]
  for(const [tag,pattern] of timings)if(pattern.test(concise))active.push(tag)
  return distinct(active)
}
// Keep custom tags, but never let a generic spreadsheet label (or a stale
// official index hit) override an explicit subject or restriction in the body.
const synonyms:Record<string,string>={'抽牌':'抽卡','抽取':'抽卡','削弱':'压制','狙击':'压制','防守':'护盾','冲击无效':'护盾','二次防御':'护盾','退场':'压制','换位':'移动','攻击':'攻击时','弃置':'弃牌','舍弃':'弃牌'}
const ordinary=new Set([...Object.values(nameToTag),'冲击','伤害','二次攻击','弃牌','堆墓','退场时','登场时','攻击时','防御时','启动主要'])
export function safeKeywords(text:string,tags:string[]){
  const calculated=semanticKeywords(text)
  if(!text.trim())return distinct(tags.filter(tag=>!/(?:敌方|对方|对手|不(?:能|得|可|会)|禁止|无法|双方|每当|支付|弃牌|需弃|对方|cannot|opponent|enemy)/i.test(norm(tag))))
  const keep=tags.filter(tag=>{
    const word=norm(tag).replace(/\s*[(（]?[+\-]?\s*\d+[)）]?\s*$/,'')
    const known=synonyms[word]||word
    if(ordinary.has(known))return calculated.includes(known)
    return !verbs.some(([,re])=>re.test(word))
  })
  return distinct([...keep,...calculated])
}
