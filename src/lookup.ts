import {change,displayId,limitOf,tally,validate,type Card,type Catalog,type Deck} from './cards.ts'
import {lookupNote} from './lookupNotes.ts'
import {evidenceFor} from './evidence.ts'
import {parseQuota,coverage,quotaBins,quotaFull,quotaMode,preservesTarget,type Quota,type Bin} from './lookupQuota.ts'
import {exactDraw,printChance} from './exact.ts'

type Filter=(c:Card)=>boolean
export type Lookup={source:Card;draw:number;take:number;clause:string;label:string;matches:Filter;quota?:Quota}
type Parsed={rule:Lookup;reason?:never}|{reason:string;rule?:never}
const kinds:Record<string,string>={
  'キャラカード':'角色','角色卡':'角色','フィールドカード':'场地','場域卡':'场地','场域卡':'场地','场地卡':'场地',
  'イベントカード':'事件','事件卡':'事件','カード':'全部','卡片':'全部'
}
const colors:Record<string,string>={赤:'红',紅:'红',红:'红',青:'蓝',藍:'蓝',蓝:'蓝',黄:'黄',黃:'黄',緑:'绿',绿:'绿',綠:'绿',紫:'紫'}
const hasRaid=(c:Card)=>evidenceFor(c)?!!evidenceFor(c)?.raid:c.keywords.includes('突袭')
const flags:[RegExp,Filter][]=[
  [/^(?:特徴を持たない|特徴を持たず|不具備特徵的)/,c=>!c.traits.length],
  [/^(?:【レイド】を持つ|【レイド】を持ち|持有【突襲】的)/,hasRaid],
  [/^【レイド】を持たない/,c=>!hasRaid(c)],
  [/^(?:【トリガー】を持たない|不持有【觸發】的)/,c=>!c.trigger],
  [/^擁有【獲得觸發】的/,c=>c.trigger==='GET']
]

// Compile the complete phrase. The remainder after the modifiers must be one
// known type or one reference. Never discard an unrecognized suffix.
function attributeFilter(term:string,refs:Filter[]):Filter|undefined{
  const filters:Filter[]=[]
  let rest=term
  const exclude=rest.match(/^(?:#(\d+)(?:以外の|特徵以外的)|特徴に#(\d+)を持たない)/)
  if(exclude){
    const match=refs[+(exclude[1]||exclude[2])]
    if(!match)return
    filters.push(c=>!match(c))
    rest=rest.slice(exclude[0].length)
  }
  const stat=rest.match(/^(必要エナジー|能源需求|能量需求|费用|(?:元々の|原始)?BP|元々の消費AP|消耗AP)(?:が|為|为)?(\d+)(以下|以上)?(?:[の的で且]|(?=#))/)
  if(stat){
    const [,attr,value,op]=stat,n=Number(value)
    if(!Number.isSafeInteger(n))return
    filters.push(c=>{
      const param=attr.endsWith('BP')?c.bp:attr.endsWith('AP')?c.ap:c.cost
      return op==='以下'?param<=n:op==='以上'?param>=n:param===n
    })
    rest=rest.slice(stat[0].length)
  }
  for(const [pattern,filter] of flags){
    const flag=rest.match(pattern)
    if(flag){
      filters.push(filter)
      rest=rest.slice(flag[0].length)
    }
  }
  const included=rest.match(/^(?:カード名に|特徴に|卡片名稱包?含有?|擁有)#(\d+)(?:を含む|を持つ|的)/)
  if(included){
    const match=refs[+included[1]]
    if(!match)return
    filters.push(match)
    rest=rest.slice(included[0].length)
  }
  const color=rest.match(/^([赤紅红青藍蓝黄黃緑绿綠紫])(色的?|の|以外の)/)
  if(color){
    filters.push(c=>(c.color===colors[color[1]])!==(color[2]==='以外の'))
    rest=rest.slice(color[0].length)
  }
  const token=rest.match(/^#(\d+)(?:的?卡片)?$/)
  const kind=Object.hasOwn(kinds,rest)&&kinds[rest]
  const accept=token?refs[+token[1]]:kind?(c:Card)=>kind==='全部'||c.kind===kind:undefined
  if(!accept)return
  return c=>accept(c)&&filters.every(f=>f(c))
}

const termToken=/〈([^〈〉]+)〉|［特[徴徵征]：([^［］]+)］|【特征[：:]([^】]+)】|「([^「」〈〉]+)」/g
// start is a UTF-16 index in the original effect. Evidence spans use Unicode
// code points. Mask whole tokens before parsing alternatives inside parentheses.
export function parseTarget(source:Card,label:string,start:number,isJp:boolean):{matches:Filter}|{reason:string}{
  const e=evidenceFor(source),text=e?.detail.effect??source.effect??''
  if(/[#$\r\n]/.test(label)||!label)return {reason:'目标格式不明确'}
  const refs:Filter[]=[]
  let missing=''
  let short=label.replace(termToken,(raw:string,name:string,trait:string,cnTrait:string,quoted:string,offset:number)=>{
    const token=name||trait||cnTrait||quoted
    const before=label.slice(0,offset),after=label.slice(offset+raw.length)
    const contains=/(?:カード名に|卡片名稱包?含有?)(?:「[^「」]+」[か或])*$/.test(before)
    const mode=name?'name':quoted&&contains?'contains':'trait'
    const negative=/^(?:以外の|特徵以外的|を持たない)/.test(after)
    const from=Array.from(text.slice(0,start+offset+raw.length-token.length-1)).length
    const ref=e?.references?.find(r=>r.section==='effect'&&r.start===from&&r.end===from+Array.from(token).length&&
      r.mode===mode&&r.label===token)
    if(e){
      if(!ref||ref.risks.some(flag=>!(negative&&flag==='excluded'))||(!ref.sameNumber&&!ref.targets.length)){
        missing=token
        return ''
      }
      const ids=new Set(ref.targets)
      if(ref.sameNumber)ids.add(e.id)
      refs.push(c=>ids.has(c.official||c.id))
    }else{
      if(quoted){missing=token;return ''}
      refs.push(c=>name?c.name===token:c.traits.includes(token))
    }
    return '#'+(refs.length-1)
  })
  if(missing)return {reason:'引用需核对「'+missing+'」'}
  // A single "name contains" clause can have several search strings. A
  // matching card is counted once even when it satisfies more than one.
  short=short.replace(/(カード名に|卡片名稱包?含有?)(#\d+(?:[か或]#\d+)+)(?=を含む|的)/g,
    (_,prefix:string,group:string)=>{
      const parts=group.split(/[か或]/).map(k=>refs[+k.slice(1)])
      refs.push(c=>parts.some(test=>test(c)))
      return prefix+'#'+(refs.length-1)
    })
  const groups:string[][]=[]
  const split=(s:string)=>s.split(isJp?/か/:/，?或|、/)
  short=short.replace(/^、|，$/g,'').replace(/〔([^〔〕]+)〕|「(#[\d#か]+)」/g,(_,a:string,b:string)=>{
    groups.push(split(a||b))
    return '$'+(groups.length-1)
  })
  const filters:Filter[]=[]
  const terms=split(short)
  if(terms.length>1&&/#\d+(?:以外|特徵以外|を持たない)/.test(short))
    return {reason:'排除对象与并列项的范围需核对'}
  for(const term of terms){
    const group=term.match(/^(.*)\$(\d+)$/)
    const options=group?groups[+group[2]].map(v=>group[1]+v):[term]
    for(const option of options){
      const f=attributeFilter(option,refs)
      if(!f)return {reason:'目标含额外限定「'+label+'」'}
      filters.push(f)
    }
  }
  return {matches:c=>c.kind!=='AP'&&c.series===source.series&&filters.some(f=>f(c))}
}

const jp=/自分の山札の上から(\d+)枚(?:見る[。、]その中から|見て、)(?:([^。/]+?)を)?(\d+)枚(?:まで)?(?:を|公開して?|自分の)?手札に加(?:える|えてもよい|え(?=、))/g
const tc=/查看(?:(\d+)張自己卡組上面的卡片|自己卡組上面的(\d+)張卡片)[。，](?:(?:公開(?:其中)?|從(?:其)?中公開)(?:最多)?(\d+)張([^。/]*?)並|(?:若有執行此動作時，)?將(?:其中)?(?:最多)?(\d+)張(?:卡片)?)加入手牌/g
const oneJp=/自分の山札の上から1枚(?:見る。そのカードが|見て、見たカードが|を見て、そのカードを自分の山札の上に置く。そのカードが)([^。/]+?)の場合、公開し手札に加(?:える|えてもよい)/g
const oneTc=/查看1張自己卡組上面的卡片，若該(?:張)?卡片為([^。/]+?)(?:時)?，可公開並加入手牌/g
const cn=/查看(?:自己|己方|自己的)?(?:牌库|卡组)(?:顶|顶部|上方)(\d+)张(?:牌|卡片)?[。，](?:公开|选择|选取|将)其中最多(\d+)张([^。/]+?)(?:并)?加入手牌/g

function separate(text:string){
  if(/枚数分、自分の山札の上からカードを見る/.test(text))return '查看张数随场面变化'
  if(/自分と相手は自身の山札/.test(text))return '双方分别查看自己的牌库，目标分开判定'
  if(/對手從中隨機選擇/.test(text))return '对手从查看范围随机选牌，不能自由选择'
  if(/このカードを手札に加える/.test(text))return '加入手牌的是发动卡本身'
  if(/公開し『手札に加える|公開したカードを『手札に加える/.test(text))return '公开后的入手动作可以替换'
  if(/不同卡片名稱|卡片名稱各不相同|異なるカード名|必要エナジーが異なる/.test(text))return '卡名或费用有去重限制'
  if(/各最多|最多各|それぞれ/.test(text))return '多个目标各自有数量限制'
  if(/BPの合計|合計BP/.test(text))return '按所选卡片的 BP 总和限制'
  if(/改為|替換成|に代わる|代わりに/.test(text))return '有替代效果，需按当前分支处理'
  if(/以下から|從以下選擇/.test(text))return '分支选项需按实际选择处理'
  if(/場外から|從自己場外/.test(text))return '涉及从场外取牌，不能按查看范围计入'
  if(/指定|任意張數|望む枚数/.test(text))return '指定条件、重排或数量可变'
  if(/ \/ /.test(text))return '同卡有多段效果，查看与入手关系需核对'
  return '查看与入手未形成单一固定检索句'
}
export function parseLookup(source:Card):Parsed|null{
  const e=evidenceFor(source)
  const text=e?.detail.effect??source.effect??''
  if(source.kind==='AP'||!text)return null
  if(e&&(!e.body?.actions.includes('查看牌库顶')||!e.body.actions.includes('加入手牌')))return null
  const special=parseQuota(source,text,parseTarget)
  if(special)return special
  const candidates=[
    ...[...text.matchAll(jp)].map(m=>({m,draw:+m[1],take:+m[3],label:m[2]||'カード'})),
    ...[...text.matchAll(tc)].map(m=>({m,draw:+(m[1]||m[2]),take:+(m[3]||m[5]),label:m[4]||'卡片'})),
    ...[...text.matchAll(oneJp),...text.matchAll(oneTc)].map(m=>({m,draw:1,take:1,label:m[1]})),
    ...[...text.matchAll(cn)].map(m=>({m,draw:+m[1],take:+m[2],label:m[3]}))
  ]
  if(!candidates.length)return e?{reason:separate(text)}:null
  if(candidates.length>1)return {reason:'多段检索需分步处理'}
  const {m,label,draw,take}=candidates[0]
  const clause=m[0],isJp=clause.startsWith('自分')
  if(draw<1||draw>25||take<1||take>draw)return {reason:'数量或目标格式不明确'}
  if(/[『』]/.test(clause)||text[m.index!-1]==='『'&&/則替換成|改為|に代わる/.test(text.slice(m.index!+clause.length)))
    return {reason:'检索条件或数量可被替换'}
  const target=parseTarget(source,label,m.index!+clause.indexOf(label),isJp)
  if('reason' in target)return target
  return {rule:{source,draw,take,clause,label,matches:target.matches}}
}

// One physical copy of the source is already known. The other copies remain
// eligible. The numerator describes available targets, not net cards gained.
export function lookupOdds(n:number,hits:number,draw:number,take:number,quota?:Quota,bins:Bin[]=[]){
  if(!Number.isSafeInteger(take)||take<1||take>draw)return null
  const one=exactDraw(n,hits,0,draw)
  if(!one)return null
  if(quota&&bins.reduce((s,b)=>s+b.qty,0)!==hits)return null
  const full=quota?quotaFull(n,draw,take,quota,bins):take===1?one:exactDraw(n,hits,0,draw,take)
  return full&&{n,hits,one,full,bins}
}
export function evaluateLookup(db:Catalog,d:Deck,rule:Lookup){
  const {source,draw,take}=rule
  if(!d.cards[source.id]||d.series!==source.series)return null
  const {entries,total}=tally(db,d)
  const targets=entries.filter(e=>rule.matches(e.card))
  const hits=targets.reduce((s,{card,qty})=>s+qty-Number(card.id===source.id),0)
  const odds=lookupOdds(total-1,hits,draw,take,rule.quota,quotaBins(rule,targets))
  return odds&&{...odds,targets}
}
export function deckLookups(db:Catalog,d:Deck){
  return tally(db,d).entries.flatMap(({card})=>{
    const parsed=parseLookup(card)
    if(!parsed)return []
    const result=parsed.rule&&evaluateLookup(db,d,parsed.rule)
    return [{card,parsed,result}]
  })
}
export function lookupPrompt(db:Catalog,d:Deck){
  const lines=deckLookups(db,d).flatMap(({card,parsed,result})=>{
    if(!result||!parsed.rule)return []
    return [displayId(card)+' 看 '+parsed.rule.draw+' 取至多 '+parsed.rule.take+
      '，剩余 '+result.n+' 张中 '+result.hits+' 张匹配，命中 '+printChance(result.one)+'，取满 '+printChance(result.full)+
      (parsed.rule.quota?'，按'+quotaMode(parsed.rule)+'计算，每张只用一次':'')+
      (parsed.rule.quota?.kind==='each'?'，各组目标 '+parsed.rule.quota.groups.map(g=>g.label+' ['+result.targets.filter(t=>g.matches(t.card)).map(t=>displayId(t.card)).join('、')+']').join(' / '):'')+
      '，匹配卡号 '+(result.targets.map(t=>displayId(t.card)).join('、')||'无')]
  })
  const notes=tally(db,d).entries.flatMap(({card})=>{
    const note=lookupNote(card)
    return note?[displayId(card)+' · '+note.type+'　'+note.text]:[]
  })
  return [...(lines.length?['检索按印刷名称和参数，仅扣除一张发动卡，其余随机，不考虑发动条件、变名、费用或后续弃牌。',...lines]:[]),
    ...(notes.length?['以下是需要区分场面或步骤的本地解读，不能直接套用固定检索概率。',...notes]:[])]
}

// Show the cost of a single substitution. Keep every current card number and
// protect all recognized searches in the draft, including this source.
export function lookupSwap(db:Catalog,d:Deck,rule:Lookup,core:Card[],members:Card[]){
  const work=db.titles.get(d.series)
  if(!work||!d.cards[rule.source.id]||validate(db,d,true).length)return null
  const before=evaluateLookup(db,d,rule)
  if(!before||rule.quota?.kind==='each'&&before.full.favorable===0n)return null
  const others=deckLookups(db,d).flatMap(x=>x.parsed.rule?[x.parsed.rule]:[])
  const theme=new Set(members)
  const donors=tally(db,d).entries.filter(({card:c,qty})=>qty>1&&c.kind!=='AP'&&
    c!==rule.source&&!core.includes(c)&&!rule.matches(c)&&!parseLookup(c))
  if(!donors.length)return null
  let best:{add:Card;remove:Card;deck:Deck;score:number}|null=null
  for(const add of work.cards){
    if(!rule.matches(add)||add===rule.source||(d.cards[add.id]||0)>=limitOf(add,d.format))continue
    for(const {card:remove} of donors){
      if(add.kind!==remove.kind||add.cost!==remove.cost||add.color!==remove.color||add.ap!==remove.ap||
         add.gen<remove.gen||remove.trigger&&remove.trigger!==add.trigger||theme.has(remove)&&!theme.has(add)||
         others.some(other=>!preservesTarget(other,remove,add)))continue
      const score=Number(theme.has(add))*4+Number(!!add.trigger)*2+Math.sign(add.bp-remove.bp)+Number(!!d.cards[add.id])
      if(best&&best.score>=score)continue
      const deck=change(change(d,remove,-1),add,1)
      if(validate(db,deck,true).length)continue
      const extra=parseLookup(add)
      if(extra&&(!extra.rule||!evaluateLookup(db,deck,extra.rule)?.hits))continue
      best={add,remove,deck,score}
    }
  }
  if(!best)return null
  const result=evaluateLookup(db,best.deck,rule)
  if(!result||result.hits!==before.hits+1||
     result.one.favorable===before.one.favorable&&result.full.favorable===before.full.favorable)return null
  return {...best,result}
}

// Build a separate, reversible variant for stranded searches. One pass per
// desired copy lets several sources share an addition before we spend another slot.
export function coverLookups(db:Catalog,original:Deck,core:Card[],members:Card[]){
  const inputs=deckLookups(db,original)
  const empty=inputs.flatMap(r=>r.parsed.rule&&r.result&&(r.result.hits===0||
    r.parsed.rule.quota?.kind==='each'&&r.result.full.favorable===0n)?[r.parsed.rule]:[])
  const work=db.titles.get(original.series)
  if(!empty.length||!work||validate(db,original,true).length)return null
  const theme=new Set(members),fixed=new Set(inputs.map(i=>i.card))
  const rules=inputs.flatMap(i=>i.parsed.rule?[i.parsed.rule]:[])
  const additions=work.cards.filter(c=>empty.some(r=>r.matches(c)))
  const steps:{add:Card;remove:Card}[]=[]
  const zero=(c:Card)=>c.cost===0&&c.ap===1&&c.gen>0&&c.kind!=='事件'
  let deck=original
  function need(r:Lookup,desired:number){
    const now=evaluateLookup(db,deck,r)!
    if(r.quota?.kind==='each'){
      const slots=coverage(r,now.bins,desired)
      if(slots>=desired*r.take)return null
      return (c:Card)=>r.matches(c)&&coverage(r,now.bins,desired,c)>slots
    }
    if(now.hits>=desired)return null
    return r.matches
  }
  for(let desired=1;desired<=2;desired++){
    for(const rule of empty)for(let slot=0;slot<(rule.quota?.kind==='each'?rule.take:1);slot++){
      const accepts=need(rule,desired)
      if(!accepts||steps.length>=6)break
      const donors=tally(db,deck).entries.filter(e=>e.qty>=2&&e.card.kind!=='AP'&&!fixed.has(e.card)&&
        steps.every(s=>s.add!==e.card))
      const needed=empty.map(r=>need(r,desired))
      let best:{add:Card;remove:Card;score:number;next:Deck}|null=null
      for(const add of additions){
        if(!accepts(add)||(deck.cards[add.id]||0)>=limitOf(add,deck.format))continue
        const covers=needed.filter(accept=>accept?.(add)).length
        for(const {card:remove,qty} of donors){
          if(remove===add||remove.color!==add.color||zero(remove)&&!zero(add)||
            rules.some(r=>!preservesTarget(r,remove,add)))continue
          const score=covers*100+Number(remove.trigger===add.trigger)*5+Number(!!add.trigger)*3
            -Number(!!remove.trigger)*3-Number(core.includes(remove))*16
            +(Number(theme.has(add))-Number(theme.has(remove)))*4+Number(add.kind===remove.kind)*4
            -Math.abs(add.cost-remove.cost)*2-Math.abs(add.ap-remove.ap)*2+qty
            -Math.max(0,remove.gen-add.gen)*3-Number(!!evidenceFor(add)?.raid)*2
          if(best&&score<=best.score)continue
          const next=change(change(deck,remove,-1),add,1)
          if(validate(db,next,true).length)continue
          const extra=parseLookup(add)
          if(extra&&(!extra.rule||!evaluateLookup(db,next,extra.rule)?.hits))continue
          best={add,remove,score,next}
        }
      }
      if(best){
        deck=best.next
        const introduced=parseLookup(best.add)?.rule
        if(introduced&&!fixed.has(best.add)){
          rules.push(introduced)
          fixed.add(best.add)
        }
        steps.push({add:best.add,remove:best.remove})
      }
    }
  }
  if(!steps.length)return null
  const results=empty.map(rule=>({rule,before:evaluateLookup(db,original,rule)!,result:evaluateLookup(db,deck,rule)!}))
  const diff=(fn:(c:Card)=>number)=>steps.reduce((n,s)=>n+fn(s.add)-fn(s.remove),0)
  return {deck,steps,results,theme:diff(c=>Number(theme.has(c))),triggered:diff(c=>Number(!!c.trigger)),cost:diff(c=>c.cost)}
}
