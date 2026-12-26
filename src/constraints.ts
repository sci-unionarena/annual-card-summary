import type {Card} from './cards.ts'

type Stat='cost'|'bp'|'ap'
type Comparison='≤'|'≥'|'='|'<'|'>'
type Owner='己方'|'对方'|'未明'
export type Threshold={stat:Stat;op:Comparison;n:number}
type CoreRule={tests:Threshold[];owner:Owner;color:string;show:string;fragment:string;candidate:boolean}
export type TargetRule=CoreRule&{
  zone:string;top?:number;containsName?:boolean;kind:Card['kind']|'';names:string[];traits:string[];excludedNames:string[];excludedTraits:string[]
  excludedColors:string[];skills:string[];reason:string;specificity:number
}
const label={bp:'BP',cost:'费用',ap:'AP'}
const variants:Record<string,string>={
  '費':'费','對':'对','場':'场','敵':'敌','藍':'蓝','綠':'绿','黃':'黄','紅':'红','選':'选','擇':'择',
  '顏':'颜','從':'从','張':'张','數':'数','於':'于','為':'为','與':'与','將':'将','發':'发',
  '庫':'库','組':'组','裡':'里','隻':'只','點':'点','種':'种','稱':'称','類':'类','標':'标','單':'单','個':'个',
  '達':'达','過':'过','線':'线','調':'调','動':'动','這':'这','該':'该','雙':'双','後':'后','讓':'让',
  '並':'并','區':'区','應':'应','徵':'征','棄':'弃','無':'无','沒':'没','開':'开',
  '須':'须','隨':'随','啟':'启','則':'则','戰':'战','鬥':'斗','時':'时','態':'态','領':'领','值':'值',
  '變':'变','減':'减','總':'总','價':'价','機':'机','維':'维','實':'实','別':'别','還':'还',
  '額':'额','寫':'写','護':'护','擊':'击','強':'强','備':'备','規':'规','礎':'础','準':'准',
  '襲':'袭','防':'防','禦':'御','條':'条','極':'极','屬':'属','設':'设','參':'参','獲':'获','兩':'两',
  '員':'员','隊':'队','艦':'舰','劍':'剑','陣':'阵','軍':'军','團':'团','龍':'龙','門':'门','風':'风',
  '騎':'骑','學':'学','銀':'银','製':'制','藥':'药','島':'岛','羅':'罗','東':'东','聯':'联','衛':'卫',
  '頂':'顶','覽':'览','礙':'碍','誌':'志','檢':'检','視':'视','擁':'拥','僅':'仅','讀':'读','絕':'绝','適':'适',
  '飛':'飞','暗':'暗','盜':'盗','賊':'贼','聖':'圣','幫':'帮','師':'师','貓':'猫','喚':'唤','營':'营','術':'术','異':'异','見':'见','陸':'陆','長':'长','層':'层','誰':'谁','統':'统','頭':'头','騰':'腾','道':'道',
  '爾':'尔','亞':'亚','陳':'陈','凱':'凯','薩':'萨','麗':'丽','會':'会','關':'关','級':'级','響':'响',
}
const normal=(s:string)=>s.normalize('NFKC').replace(/[\u3400-\u9fff]/g,c=>variants[c]??c)
const key=(s:string)=>normal(s).toLowerCase().replace(/[\s·・]/g,'')
export {key as targetKey}
export function matchesThreshold(value:number,t:Threshold){
  return t.op==='='?value===t.n:t.op==='≤'?value<=t.n:t.op==='≥'?value>=t.n:t.op==='>'?value>t.n:value<t.n
}
function operator(s:string):Comparison{
  if(/不低于|不少于|不小于|至少|以上|>=|≥|≧|达到/.test(s))return '≥'
  if(/不高于|不大于|不多于|不超过|至多|最多|以下|以内|之内|<=|≤|≦/.test(s))return '≤'
  if(/超过|高于|大于|多于|>/.test(s))return '>'
  if(/小于|少于|低于|不到|不足|</.test(s))return '<'
  return '='
}
const attr='(?:原始|原本|基础|初始)?(?:BP|战斗力|战力|消耗AP|AP(?:消耗|费用|需求|成本|值)?|费用|所需的?能量|需要的?能量|必要能量|所需能源|必要能源|能量(?:需求|费用|消耗|要求)|登场费|所需AP)'
const op='不高于|不大于|不超过|不多于|不低于|不小于|不少于|至多|至少|最多|以上|以下|小于|少于|低于|不到|不足|大于|多于|超过|高于|达到|恰为|恰好为|等于|是|为|>=|<=|≥|≤|≧|≦|=|<|>'
const tail='(?:及|或|以)?(?:以上|以下|以内|之内)'
const statName=(s:string):Stat=>/BP|战力|战斗力/i.test(s)?'bp':/AP/i.test(s)?'ap':'cost'
// Keep the two syntaxes disjoint. Prefix and trailing stat labels must never
// consume one another's numbers in a sequence such as “BP 4500、消耗 1 AP”.
const numeric=new RegExp(
  '('+attr+')(?:值|成本)?(?:必须|需|须|是|为|在|:)?('+op+')?(\\d+)(?:点)?('+tail+')?'
  +'|('+op+')?(\\d+)(?:点)?(费用?|BP|AP)('+tail+')?','gi')
const ranges=new RegExp('('+attr+')(?:为|在|:)?(\\d+)(?:到|至|~|～|—|–|-)(\\d+)(?:之间)?','gi')
const repeated=new RegExp('('+attr+')((?:'+op+')?\\d+(?:'+tail+')?)(且|并且|但|同时)('+op+')(\\d+)','gi')
const payment=/(?:支付|付出|花费|额外消耗|少消耗|多消耗|使用|消耗掉|回复|恢复|获得|扣除|损失|节省|降低|增加|减少|加上|加|减|上升|下降|强化|提升|削减|加算|减算|减去|等同于|[+−－\-×*])(?:额外|了|的|为|至|数值)?$/i
function thresholds(masked:string){
  const s=masked.replace(ranges,'$1≥$2且$1≤$3').replace(repeated,'$1$2$3$1$4$5')
  const tests:Threshold[]=[]
  for(const m of s.matchAll(numeric)){
    const before=s.slice(0,m.index)
    const after=s.slice(m.index!+m[0].length)
    const stat=statName(m[1]||m[7])
    // “BP +1000”, “BP 下降 1000”, payments and numeric changes are
    // outcomes or prices. A BP value on a described card is a predicate.
    if(payment.test(before)||/[\d.、]\d+\.$/.test(before)||/^\.\d/.test(after))continue
    if(!m[1]&&/[\d.]$/.test(before))continue
    if(!m[1]&&/(?:提升|下降|增加|减少|加|减|扣|提高|降至|变为|改为|调整为)(?:自身的?|其|目标|角色的?)?$/.test(before))continue
    if(/(?:自身|本卡|此卡|此牌|本角色|该角色|自己这张卡|这张卡|这名角色)(?:的)?$/.test(before)&&!/^[^,]{0,12}的(?:角色|卡牌|单位)/.test(after))continue
    if(stat==='ap'){
      if(/^(?:】|\]|\)|发动时|来发动|即可|才能|可以|之后|为成本|为了)/.test(after))continue
      if(/(?:再|额外|支付|花费|花|须|需先|首先|先|每|再额外)(?:消耗|耗费)?$/.test(before)&&!/^(?:AP|消耗AP)(?:为|等于)/i.test(m[0]))continue
      // AP on a noun is an attribute only within the same target group.
      // “消耗 1 AP，从手牌…” and “支付 AP 1” are activation costs.
      if(/^(?:卡|点卡|后|时|来|作为|为代价|发动|将|让|使|从|可|并从|并让|并将|可从|即可|选择|支付)/.test(after))continue
      if(/(?:消耗|消费|耗费)$/.test(before)||/^消耗AP/i.test(m[0])){
        if(!/^[^,。;]{0,45}?(?:的|且|并非|[红蓝黄绿紫]色|角色|单位|卡牌|名为|事件|场地|特征)/.test(after)&&
          !/^(?:为|等于|\d)/.test(m[0].replace(/^消耗AP/i,'')))continue
        if((!after&&!/^消耗AP(?:为|等于)/i.test(m[0]))||/^(?:,(?!(?:且|并且|原始|BP|费用|[红蓝黄紫绿]色|⌜))|、(?:从|将|让|使|选择|若|令)|:)/.test(after))continue
      }
      if(/(?:以|额外|支付|消耗额外|减少|多花|少花)$/.test(before)||/^(?:费用)?(?:为?代价|换取|恢复|减少|增加|发动|后)/.test(after))continue
    }
    if(stat==='cost'&&/^(?:用)?(?:加|减|增加|减少|上升|下降|变为|改为)/.test(after))continue
    const value=Number(m[3]||m[6])
    const sign=operator([m[2],m[4],m[5],m[8]].join(''))
    if(value>1000000||tests.some(t=>t.stat===stat&&t.n===value&&t.op===sign))continue
    tests.push({stat,op:sign,n:value})
  }
  return tests
}
type Ref={kind:'trait'|'name';value:string;source:string}
const reference=/[【\[(〈《「『“]\s*((?:特征|特徴|特性|卡名|名称)\s*[:：]\s*[^】\])〉》」』”\n]{1,100})[】\])〉》」』”]|[〈《「『“]([^〉》」』”\n]{1,100})[〉》」』”]|<([^\d\s=<>][^<>。\n]{0,90})>|(?:特征|特徴|特性|卡名|名称)\s*[:：]\s*([^,\s;。、“〈《「『]{1,50})/g
const refMark=/⌜(\d+)⌝/g
function maskText(text:string,refs:Ref[]){
  return normal(text).replace(/[⌜⌝]/g,'').replace(reference,(source,a,b,c,d)=>{
    const value=(a||b||c||d).replace(/^(?:特征|特徴|特性|卡名|名称)\s*[:：]\s*/,'').trim()
    const kind=/^(?:[【\[(〈《「『“]\s*)?(?:特征|特徴|特性)\s*[:：]/.test(source)?'trait':'name'
    return '⌜'+(refs.push({source,value,kind})-1)+'⌝'
  }).replace(/(\d),(?=\d{3}(?!\d))/g,'$1').replace(/[ \t\r\u3000]/g,'')
    .replace(/(?:或|及)(以上|以下|以内)/g,'$1')
}
const exclusionBefore=/(?:除|除了|排除|不含|不包括|不包含|不具备|不具有|没有特征|无特征|并非|不是|非|不为|不可选|不能选|不得选|无法选|不可为|不得为|不选|不属于)(?:择|中|取|拥有)?(?:卡名为?|名为|属于|特征为?)?$/
const exclusionAfter=/^(?:的)?(?:以外|之外|除外|以外的|之外的|不包括在内|不能选|不可选|不得选|无法选|不可作为目标)/
function isExcluded(source:string,index:number,n:number){
  return exclusionBefore.test(source.slice(0,index))||exclusionAfter.test(source.slice(index+n))
}
const colorTerm=/([红蓝黄绿紫])(?:色|属性|系|(?=角色|卡牌|卡片|事件|单位|场地|\d+费|⌜))/g
const ownerSelf=/己方|我方|本方|自己(?:的|场|前|手|牌|所属|所有)|我军|友方|我控制|你(?:的|所|控|场|手|牌)|自身(?:的)?(?:场上|手牌|牌库|场外|前线)/
const ownerEnemy=/对手|对方|敌方|敌人|对面|敌军|敌人|敌侧|对战方/
const fromZone=/场外|弃牌(?:区|堆)?|废弃区|墓地|手牌|手中|牌库|卡组|牌组|卡库|山札|移除区|除外区|生命区|前线|前排|战斗区|能源线|能量线|能量区|能源区|后排|场上/g
function toZone(z:string){
  if(/弃牌|墓地|废弃/.test(z))return '场外'
  if(/山札|卡库|卡组|牌组/.test(z))return '牌库'
  if(/前排|战斗区/.test(z))return '前线'
  if(/能源线|能量区|能源区|后排/.test(z))return '能量线'
  return z==='除外区'?'移除区':z==='手中'?'手牌':z
}
const zoneAlternatives=/(?:手牌|场外|弃牌区|移除区|牌库|牌组|卡组|前线|能量线|能源线)(?:中)?(?:或|和|及|与)(?:己方|自己)?(?:手牌|场外|弃牌区|移除区|牌库|牌组|卡组|前线|能量线|能源线)/
function origin(s:string){
  const both=s.match(zoneAlternatives)?.[0]
  if(both)return [...new Set(Array.from(both.matchAll(fromZone),m=>toZone(m[0])))].join(both.includes('或')?'或':'和')
  for(const m of s.matchAll(fromZone)){
    const before=s.slice(0,m.index)
    if(/(?:加入|回到|返回|移回|送回|放回|还回|移至|退至|置于|放到|移到|放入|到|置入|送至|回收至|收回|作为|送回|送入|移入)(?:了|自己的|己方的?|对方的?)?$/.test(before))continue
    if(/(?:消耗|丢弃|舍弃|弃置|支付|将)\d+张$/.test(before)&&s.includes('置于场外'))continue
    if(/(?:角色卡?|单位|事件卡|场地卡)(?:以.*)?(?:在|到|至)(?:己方的?)?$/.test(before))continue
    return toZone(m[0])
  }
  return ''
}
const blueprints=/查看|看|翻开|公开|揭示|检视|展示/
const carryLookup=/其中|这些牌|这些卡|上述|从中|刚才|^可?(?:展示|公开|选择)/
const startsTarget=/^(?:(?:可以|可|须|才可|便可|还可|能|再|随后|并|且|然后|接着|再度|同时|并且|另外|另|还|改为|则|就|若|当|如|如果|若是|如果能|必须|直接|额外|最多|至多|把|将|让|使|激活|给予|给|令|把|选中?|选择|指[定名]|从|由|于|在)){0,6}(?:己方|自己|本方|我方|你的|友方|敌方|对方|对手|敌人|手牌|牌组|卡组|场外|牌库|移除区|弃牌区|前线|能量线)/
const hasRefOrAttr=/⌜\d+⌝|\d+费|费用|BP|AP|能量需求|所需能量|[红蓝黄紫绿]色/i
const hasNoun=/角色|单位|卡片|角色卡|场地卡|事件卡|卡牌|⌜\d+⌝/
const endAction=/收回|返回手牌|加入手牌|移入|登场$|置于场外|退场$|激活$|休息$|后$|时$/
function pieces(text:string){
  // Commas often separate attributes, not actions. An exclusion following
  // the action still modifies that target, e.g. “加入手牌，不能选〈甲〉”.
  const out:string[]=[]
  let prev=''
  const flush=()=>{if(prev)out.push(prev);prev=''}
  for(const part of text.replace(/(?<=角色|单位|角色卡|⌝|手牌|场外|成功|如此|登场|退场|休息|激活|移除区|之后|以后|手牌后|场外后|角色时|时|后)(?=(?:然后|随后|之后|接着|再将|再从|再选|并从|并将|并使|并令|使对方|使己方|则|可从|就从|可让|可令|让对方|令对方|,?另选|再把|同时使))/g,',').split(/[,]/)){
    if(!part)continue
    const except=/^(?:但|且|并|目标)?(?:不能选|不可选|不得选|不包括|不得为|排除|不含|不选择|(?:并)?非⌜|除⌜)/.test(part)
    const transfer=startsTarget.test(part)||/^(?:然后|成功|重新|随后|若|如果|当|接着|此时|再从|再将|再选|再使|或(?:把|令|让|可)|并(?:从|将|使|令)|(?:可|才可|可以)?(?:将|把|使|让|令|选择|选取|从|查看|抽|公开|展示|取回|检索|支付)|然后|该角色|自身|本卡|余下|其余|每回合)/.test(part)
    const grammar=/^(?:目标(?:需要|须|必须)?|并且|且|需|其|同时|并|另需|还需|及|和)?(?:消耗|需要|所需|必要|费用|能量|BP|原始|原本|AP|[红蓝黄紫绿]色|战力|特征|名为|卡名|持有|具有|带有|拥有|⌜|[0-9]+费|的(?:角色|卡牌)|不含)/i.test(part)
    const pending=prev&&!(endAction.test(prev)||/^(?:消耗|支付|花费)(?:\d+点?AP|AP\d+)$/i.test(prev))
    const alternative=/^或(?:者)?(?:[红蓝黄紫绿]色|⌜|[0-9]|费用|原始|BP|消耗|AP|任一)/i.test(part)&&hasRefOrAttr.test(prev)
    const openSource=/^(?:(?:可以?|须)?(?:从|由|在))?(?:己方|自己|我方|对方|对手|敌方)?的?(?:手牌|手中|场外|弃牌区|牌组|牌库|卡组|移除区|前线|能量线|场上|墓地)(?:中|内|里)?$/.test(prev)
    const merge=except||alternative||openSource||(!transfer&&pending&&grammar&&(/角色|单位|⌜|手牌|场外|场上|己方|对方|选择|选取|前线|牌库|从中|其中/.test(prev)||hasRefOrAttr.test(prev)))
    if(prev&&!merge)flush()
    prev+=prev?','+part:part
  }
  flush()
  return out
}


type Source={zone:string;owner:Owner;top?:number}
function topCount(s:string){
  const found=s.match(/(?:牌库|卡库|牌组|卡组|山札)(?:的)?(?:最上方|上方|上面|顶部|顶端|顶|前)(?:的)?(?:查看|翻开|翻出|公开|抽取|看|展示)?(?:至多|最多)?([0-9一二三四五六七八九十两]+)(?:张|枚|卡)/)
  if(!found)return
  const raw=found[1].replace(/两/g,'二')
  const digit=(v:string)=>'零一二三四五六七八九'.indexOf(v)
  let n=Number(raw)
  if(raw.length===1&&!Number.isFinite(n)&&raw!=='十')n=digit(raw)
  else if(/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(raw)){
    const [a,b]=raw.split('十')
    n=(a?digit(a):1)*10+(b?digit(b):0)
  }
  if(Number.isInteger(n)&&n>0&&n<=50)return n
}
function sourceFor(s:string,inherited?:Source):Source{
  // Remove timing qualifiers. They are not the owner of the target.
  const focus=s.replace(/(?:己方|我方|自己|对方|对手|敌方)(?:的)?(?:回合(?:内|中|结束|开始)?|行动阶段|攻击阶段|主要阶段)(?:时)?/g,'')
  const enemy=ownerEnemy.test(focus),own=ownerSelf.test(focus)
  const zone=origin(focus)||inherited?.zone||''
  const implicit=/(?:从|由|于|把|将|查看|检索|公开|翻开|展示)(?:自己的?)?(?:手牌|手中|牌库|牌组|卡组|弃牌|废弃区|场外|墓地|移除区|能量线|能源线|生命区|山札|卡库)|(?:手牌|手中|牌库|牌组|卡组|场外|弃牌区|墓地|移除区)(?:中|里|内|顶|的|选取|选择|取回|有|让)|(?:若|如果|当|只要)(?:场上)?(?:存在|有)|突袭⌜|检索⌜|回收⌜|我场上|你(?:有|可以从)|牌库顶/.test(focus)
  const owner:Owner=enemy?'对方':own?'己方':inherited?.owner??(implicit?'己方':'未明')
  return {owner,zone:zone||'未明',top:zone==='牌库'?(topCount(focus)??inherited?.top):undefined}
}
function contradiction(tests:Threshold[]){
  for(const stat of ['cost','ap','bp']){
    let low=0,high=Infinity
    for(const row of tests){
      if(row.stat!==stat)continue
      if(row.op==='≥'||row.op==='>'||row.op==='=')low=Math.max(low,row.n+Number(row.op==='>'))
      if(row.op==='≤'||row.op==='<'||row.op==='=')high=Math.min(high,row.n-Number(row.op==='<'))
    }
    if(low>high)return true
  }
  return false
}
function compile(s:string,refs:Ref[],prior?:Source):TargetRule|null{
  const excludedNames:string[]=[],excludedTraits:string[]=[],excludedColors:string[]=[],traits:string[]=[],names:string[]=[],colors:string[]=[],skills:string[]=[]
  const unique=(list:string[],v:string)=>{if(v&&!list.includes(v))list.push(v)}
  const {owner,zone,top}=sourceFor(s,prior)
  const tests=thresholds(s)
  for(const m of s.matchAll(refMark)){
    const ref=refs[Number(m[1])]
    const negative=isExcluded(s,m.index!,m[0].length)
    unique(ref.kind==='name'?(negative?excludedNames:names):(negative?excludedTraits:traits),ref.value)
  }
  for(const m of s.matchAll(colorTerm))unique(isExcluded(s,m.index!,m[0].length)?excludedColors:colors,m[1])
  for(const m of s.matchAll(/(?:具有|带有|拥有|具备|带)(?:【|\[)?(二次防御|二次攻击|冲击无效|狙击|突袭|移动)(?:】|\])?/g))unique(skills,m[1])
  const color=colors.length===1?colors[0]:''
  const specificity=tests.length+names.length+traits.length+skills.length+Number(!!color)
  if(!specificity&&!excludedNames.length&&!excludedTraits.length&&!excludedColors.length&&!colors.length)return null
  const containsName=/(?:名称|卡名|名字|名中|名词)(?:中)?(?:含有|含|包含|带有|包括|带|有|具有)(?:文字|字样)?⌜/.test(s)
  const role=/角色|单位|人物|角色牌|角色卡|突袭⌜|[名个](?:[^,]{0,32})角色/.test(s)
  const event=/事件(?:卡|牌|类型|$|的)|事件(?=加入|送|回|置)/.test(s)
  const field=/场地(?:卡|牌|类型|$|的)|场地(?=加入|送|回|置)/.test(s)
  const kind:TargetRule['kind']=role?'角色':event?'事件':field?'场地':tests.some(t=>t.stat==='bp')?'角色':''
  const ambiguous=s.replace(zoneAlternatives,'区域').replace(/登场或(?:进行|发动)?突袭/,'登场')
  // Restrictive clauses are allowed only as unambiguous explicit exclusions
  // following a positive group. A global ban must never generate support.
  const effect=ambiguous.replace(/(?:,|、|且|但|并)(?:目标)?(?:不能选|不可选|不得选|不能选择|不可选择|不得选择|不含|排除)(?:择|中|取)?(?:名为)?⌜\d+⌝/g,'')
    .replace(/(?:不为|不是|并非|非|不含|不具备|不具有|不属于)(?:卡名为?|名为|特征为?)?(?:⌜\d+⌝|[红蓝黄紫绿]色)/g,'')
  let reason=''
  if(owner==='对方')reason='对方对象'
  else if(owner!=='己方')reason='归属未明'
  else if(/双方|任一方|各自的|两方/.test(s))reason='涉及双方'
  else if(/(?:不能|无法|不可|不得|禁止|不允许|不应|不可以|不能够)(?:再|突袭|取回|加入|公开|展示|回收|获得|拥有|使用|被|从|让|使|令|将|选|用|指定|有|攻击|防御|登场|作为|抽|检索|在|于|成为|以|对)|不(?:存在|等于|包含|具备|具有|拥有|属于|是|为|得|含有)|(?:并非|不是|非)(?:BP|AP|费用)|没有|并无|不存在|未拥有|未持有|未满|除非|不在场|无(?:任何|其他|⌜|\d|[红蓝黄紫绿]色|角色|单位)|[≠!]=?/.test(effect))reason='否定或禁止条件'
  else if(/(?:本卡|此卡|这张卡|自身|自己这张卡|该角色)(?:的)?(?:BP|AP|战力|费用)|(?:自身|此卡|本卡)(?:本回合)?(?:获得|得到)|(?:名称|卡名|特征)(?:变为|改为|视为)|(?:费用|BP|AP)(?:总和|合计|之和)|合计|总计|总和|之和|不多于其|与其相同|数量相同|同名卡|卡名不同|同样条件|最高|最低/.test(effect))reason='自身、合计或动态要求'
  else if(specificity===0)reason='只有排除条件'
  else if(/或|任一项|二选一|三选一|任选其一|其中之一|任选一项|及其一|分别|各选|各取|各至多|各一张|各1张|\/|[红蓝黄紫绿]、[红蓝黄紫绿]色/.test(ambiguous)
      ||names.length>1||colors.length>1||Number(role)+Number(event)+Number(field)>1
      ||/(?:角色|单位|卡牌|角色卡|⌜\d+⌝)(?:以及|和|与|且|并|及|、)(?:另|另一个|再|至多|最多)?(?:1名|一名|1张|一张|己方|对方|敌方)|(?:角色|单位).{0,12}(?:角色|单位)/.test(ambiguous))reason='有多对象或备选分支'
  else if(contradiction(tests)||names.some(v=>excludedNames.includes(v))||traits.some(v=>excludedTraits.includes(v))||excludedColors.includes(color))reason='条件冲突'
  else if(!hasNoun.test(s)&&!kind&&!/张|[红蓝黄绿紫]色卡|卡片|事件|场地/.test(s))reason='目标类型未明'
  else if(!role&&!event&&!field&&!names.length&&!traits.length&&!/卡片|卡牌|[红蓝绿黄紫]色卡|单位|张[^,]{0,22}卡/.test(s))reason='没有可确认的对象'
  const fragment=s.replace(refMark,(_,i)=>refs[Number(i)].source)
  const limits=[...tests.map(t=>label[t.stat]+' '+t.op+' '+t.n),
    ...colors.map(c=>c+'色'),...skills.map(k=>'具备'+k),...traits.map(t=>'［特征：'+t+'］'),...names.map(n=>(containsName?'名称含':'')+'〈'+n+'〉'),
    ...excludedColors.map(c=>'排除'+c+'色'),...excludedTraits.map(t=>'排除［特征：'+t+'］'),...excludedNames.map(n=>'排除〈'+n+'〉')]
  const show=owner+(zone==='未明'?'':zone)+(kind?' · '+kind:'')+' · '+limits.join('，')+(reason&&owner==='己方'?'（'+reason+'）':'')
  return {tests,owner,color,candidate:!reason,fragment,show,zone,top,containsName,kind,names,traits,excludedNames,excludedTraits,excludedColors,skills,reason,specificity}
}
/** Return static constraints in reading order, including declined (non-candidate)
 * clauses. Rules describe card properties only, not presence in a live zone. */
export function allTargetRules(text:string):TargetRule[]{
  const refs:Ref[]=[]
  const raw=maskText(text,refs)
  const out:TargetRule[]=[]
  let prior:Source|undefined
  for(const sentence of raw.split(/[。;!?\n]/)){
    if(!sentence)continue
    for(const part of pieces(sentence)){
      const usePrior=carryLookup.test(part)?prior:undefined
      const preview=blueprints.test(part)&&/牌库|牌组|卡组|山札/.test(part)
      if(preview)prior=sourceFor(part)
      else if(!/^(?:其中|可?展示|可?公开|可?选择|从中|将其中|张数|数量|每有)/.test(part))prior=undefined
      const rule=compile(part,refs,usePrior)
      if(!rule)continue
      if(/^目标(?:须|必须|需|要求|应)/.test(part)&&out.length){
        const last=out.at(-1)!
        last.candidate=false
        last.reason='目标另有独立要求'
        last.show+='（另有要求，须核对）'
      }
      out.push(rule)
    }
  }
  // A printed raid keyword has its own same-name, lower-cost lookup. Do not
  // count this boilerplate as a third target in a multi-step deployment.
  if(out.some(r=>r.tests.length))return out.filter(r=>!/^突袭〈[^〉]+〉后激活$/.test(r.fragment))
  return out
}
/** Compatibility entry point for consumers interested in numerical tests. */
export function targetRules(text:string):TargetRule[]{return allTargetRules(text).filter(r=>r.tests.length)}
export function qualifies(c:Card,rule:CoreRule&Partial<TargetRule>){
  if(!rule.candidate||rule.owner!=='己方'||c.kind==='AP')return false
  const kind=rule.kind??'角色'
  if(kind&&kind!==c.kind||rule.color&&rule.color!==c.color||rule.excludedColors?.includes(c.color))return false
  if(!rule.tests.every(t=>(t.stat!=='bp'||c.bp>0)&&matchesThreshold(c[t.stat],t)))return false
  if(rule.names?.length||rule.excludedNames?.length){
    const names=[key(c.name),key(c.original)]
    if(rule.names?.some(n=>!names.some(v=>rule.containsName?v.includes(key(n)):v===key(n)))||rule.excludedNames?.some(n=>names.includes(key(n))))return false
  }
  if(rule.traits?.length||rule.excludedTraits?.length){
    const tags=c.traits.map(key)
    if(rule.traits?.some(t=>!tags.includes(key(t)))||rule.excludedTraits?.some(t=>tags.includes(key(t))))return false
  }
  return !rule.skills?.length||rule.skills.every(k=>c.keywords.includes(k))
}
