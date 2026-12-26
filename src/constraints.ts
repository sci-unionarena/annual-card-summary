import type {Card} from './cards.ts'

type Stat='cost'|'bp'|'ap'
type Comparison='≤'|'≥'|'='|'<'|'>'
export type Threshold={stat:Stat;op:Comparison;n:number}
export type TargetRule={tests:Threshold[];owner:'己方'|'对方'|'未明';color:string;show:string;fragment:string;candidate:boolean}
const label={bp:'BP',cost:'费用',ap:'AP'}
function operator(str:string):Comparison{
  if(/不低于|不少于|至少|以上|>=|≥|及以上/.test(str))return '≥'
  if(/以下|以内|不多于|不高于|不超过|至多|最多|<=|≤/.test(str))return '≤'
  if(/大于|高于|超过|>/.test(str))return '>'
  if(/小于|低于|少于|</.test(str))return '<'
  return '='
}
function stat(s:string):Stat{return /bp/i.test(s)?'bp':/ap/i.test(s)?'ap':'cost'}
export function matchesThreshold(value:number,t:Threshold){
  return t.op==='='?value===t.n:t.op==='≤'?value<=t.n:t.op==='≥'?value>=t.n:t.op==='>'?value>t.n:value<t.n
}
// Conservative extraction. Numeric BP deltas, e.g. +1000, are never treated
// as target predicates. Split compound instructions to avoid pairing the cost
// of a returned card with the BP of the replacement.
export function targetRules(text:string){
  const parts=text.normalize('NFKC').replace(/費/g,'费').replace(/對/g,'对').replace(/場/g,'场').replace(/敵/g,'敌').replace(/藍/g,'蓝').replace(/綠/g,'绿').replace(/黃/g,'黄').replace(/紅/g,'红').split(/。|;|[!?]|\n|(?:成功|然后|之后|随后|手牌后|场外后),?|,(?=可从|再从|从手|将手|接着|再将|并将|你可从)/g)
  const out:TargetRule[]=[]
  for(const s of parts){
    const tests:Threshold[]=[]
    const add=(attr:string,mask:string,value:string)=>{
      const t={stat:stat(attr),op:operator(mask),n:Number(value)}
      if(t.n>100000||tests.some(c=>c.stat===t.stat&&c.n===t.n&&c.op===t.op))return
      tests.push(t)
    }
    for(const m of s.matchAll(/(BP|费用|需要能量|所需能量|消耗AP|AP|能量需求|所需能源)\s*(?:值|成本)?\s*(不高于|不超过|不低于|不少于|至多|至少|最多|不多于|小于|少于|低于|大于|超过|高于|恰为|等于|是|为|>=|<=|≥|≤|=|<|>)?\s*(\d+)\s*(以上|以下|以内)?/gi)){
      add(m[1],(m[2]??'')+(m[4]??''),m[3])
    }
    for(const m of s.matchAll(/(?:(不高于|不超过|不低于|不少于|至多|至少|最多|小于|少于|低于|大于|超过|高于|恰为|等于|>=|<=|≥|≤|=|<|>)\s*)?(\d+)\s*(费|BP|AP)(?:用)?\s*(以上|以下|以内)?/gi)){
      const prefix=s.slice(0,m.index)
      if(/(?:加|减|强化|增加|减少|支付|花费|恢复|获得|损失|[+\-−])\s*$/i.test(prefix)||/[\d.]\s*$/.test(prefix))continue
      if(m[3].toUpperCase()==='AP'&&/消耗\s*$/.test(prefix)&&!/的.{0,7}角色|角色卡|登场/.test(s.slice(m.index!+m[0].length)))continue
      add(m[3],(m[1]??'')+(m[4]??''),m[2])
    }
    if(!tests.length)continue
    const owner=/(?:敌方|对手|对方|对面)/.test(s)?'对方':/己方|我方|自己|从手牌|从牌库|手牌让|将手牌|从牌组/.test(s)?'己方':'未明'
    const color=s.match(/([红蓝紫绿黄])色(?:的)?(?:\s*\d+\s*费)?\s*(?:角色|卡牌)/)?.[1]||''
    const candidate=owner==='己方'&&/角色|单位/.test(s)&&!/或者|(?:费用|BP|AP).{0,14}或(?:以上|以下|者|\d+)|自身的?BP|自己这张卡|本卡的?BP|不为|不等于|不能防御/.test(s)
    out.push({tests,owner,color,candidate,fragment:s.trim(),show:owner+' · '+[...tests.map(t=>label[t.stat]+' '+t.op+' '+t.n),...(color?[color+'色']:[])].join('，')})
  }
  return out
}
export function qualifies(c:Card,rule:TargetRule){
  return rule.candidate&&c.kind==='角色'&&(!rule.color||c.color===rule.color)&&rule.tests.every(t=>(t.stat!=='bp'||c.bp>0)&&matchesThreshold(c[t.stat],t))
}
