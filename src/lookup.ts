import {change,displayId,limitOf,tally,validate,type Card,type Catalog,type Deck} from './cards.ts'
import {evidenceFor} from './evidence.ts'
import {exactDraw,printChance} from './exact.ts'

type Filter=(c:Card)=>boolean
export type Lookup={source:Card;draw:number;take:number;clause:string;label:string;matches:Filter}
type Parsed={rule:Lookup;reason?:never}|{reason:string;rule?:never}
const kinds:Record<string,string>={
  'キャラカード':'角色','角色卡':'角色','フィールドカード':'场地','場域卡':'场地','场域卡':'场地','场地卡':'场地',
  'イベントカード':'事件','事件卡':'事件','カード':'全部','卡片':'全部'
}
const colors:Record<string,string>={赤:'红',紅:'红',红:'红',青:'蓝',藍:'蓝',蓝:'蓝',黄:'黄',黃:'黄',緑:'绿',绿:'绿',綠:'绿',紫:'紫'}
const own=(v:Record<string,string>,k:string)=>Object.hasOwn(v,k)?v[k]:undefined

// Compile the entire target phrase. A prefix match could silently drop exclusions,
// a per-name quota or a second alternative.
function attributeFilter(term:string,refs:Filter[]):Filter|undefined{
  const m=term.match(/^(?:#(\d+)(?:以外の|特徵以外的))?(?:(必要エナジー|能源需求|能量需求|费用|BP|元々の消費AP)(?:が|為|为)?(\d+)(以下|以上)?[の的で])?(?:(?:カード名に|特徴に|卡片名稱包?含有?)#(\d+)(?:を含む|を持つ|的))?(?:([赤紅红青藍蓝黄黃緑绿綠紫])(?:色|の))?(.+)$/)
  if(!m)return
  const [,except,attr,num,op,include,color,kind]=m
  const token=kind.match(/^#(\d+)(?:的卡片)?$/)
  const k=own(kinds,kind)
  const accept=token?refs[+token[1]]:k?(c:Card)=>k==='全部'||c.kind===k:undefined
  if(!accept||except&&!refs[+except]||include&&!refs[+include])return
  return c=>{
    if((except&&refs[+except](c))||(include&&!refs[+include](c))||(color&&c.color!==colors[color])||!accept(c))return false
    if(!attr)return true
    const value=attr==='BP'?c.bp:attr==='元々の消費AP'?c.ap:c.cost
    return op==='以下'?value<=+num:op==='以上'?value>=+num:value===+num
  }
}
const jp=/自分の山札の上から(\d+)枚見る[。、]その中から([^。/]+?)を(\d+)枚まで公開し手札に加える/g
const tc=/查看(\d+)張自己卡組上面的卡片[。，]公開其中最多(\d+)張([^。/]+?)並加入手牌/g
const cn=/查看(?:自己|己方|自己的)?(?:牌库|卡组)(?:顶|顶部|上方)(\d+)张(?:牌|卡片)?[。，](?:公开|选择|选取|将)其中最多(\d+)张([^。/]+?)(?:并)?加入手牌/g
const termToken=/〈([^〈〉]+)〉|［特[徴徵征]：([^［］]+)］|【特征[：:]([^】]+)】|「([^「」]+)」/g
export function parseLookup(source:Card):Parsed|null{
  const e=evidenceFor(source)
  const text=e?.detail.effect??source.effect??''
  if(source.kind==='AP'||!text)return null
  if(e&&(!e.body?.actions.includes('查看牌库顶')||!e.body.actions.includes('加入手牌')))return null
  const candidates=[...text.matchAll(jp),...text.matchAll(tc),...text.matchAll(cn)]
  if(!candidates.length)return e?{reason:'查看与入手未形成单一固定检索句'}:null
  if(candidates.length>1)return {reason:'多段检索需分步处理'}
  const m=candidates[0],clause=m[0],isJp=clause.startsWith('自分')
  const label=m[isJp?2:3],draw=+m[1],take=+m[isJp?3:2]
  if(draw<1||draw>25||take<1||take>draw||/[#\r\n]/.test(label))return {reason:'数量或目标格式不明确'}
  const start=m.index!+clause.indexOf(label)
  const refs:Filter[]=[]
  let missing=''
  const short=label.replace(termToken,(raw:string,name:string,trait:string,cnTrait:string,quoted:string,offset:number)=>{
    const token=name||trait||cnTrait||quoted
    const before=label.slice(0,offset),after=label.slice(offset+raw.length)
    const mode=name?'name':quoted&&/(?:カード名に|卡片名稱包?含有?)$/.test(before)?'contains':'trait'
    const negative=/^(?:以外の|特徵以外的)/.test(after)
    // Multiple alternatives after an exclusion may differ in scope.
    if(negative&&/[か或]/.test(after)){missing=token;return ''}
    const from=Array.from(text.slice(0,start+offset+raw.indexOf(token))).length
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
      // A user-authored table has no authoritative alias dictionary.
      if(quoted){missing=token;return ''}
      refs.push(c=>name?c.name===token:c.traits.includes(token))
    }
    return '#'+(refs.length-1)
  })
  if(missing)return {reason:'引用需核对「'+missing+'」'}
  const filters:Filter[]=[]
  for(const term of short.split(isJp?'か':'或')){
    const f=attributeFilter(term,refs)
    if(!f)return {reason:'目标含额外限定「'+label+'」'}
    filters.push(f)
  }
  return {rule:{source,draw,take,clause,label,matches:c=>c.kind!=='AP'&&c.series===source.series&&filters.some(f=>f(c))}}
}

// One physical copy of the source is already known. The other copies remain
// eligible. The numerator describes available targets, not net cards gained.
export function lookupOdds(n:number,hits:number,draw:number,take:number){
  if(!Number.isSafeInteger(take)||take<1||take>draw)return null
  const one=exactDraw(n,hits,0,draw)
  if(!one)return null
  const full=take===1?one:exactDraw(n,hits,0,draw,take)!
  return {n,hits,one,full}
}
export function evaluateLookup(db:Catalog,d:Deck,rule:Lookup){
  const {source,draw,take}=rule
  if(!d.cards[source.id]||d.series!==source.series)return null
  const {entries,total}=tally(db,d)
  const targets=entries.filter(e=>rule.matches(e.card))
  const hits=targets.reduce((s,{card,qty})=>s+qty-Number(card.id===source.id),0)
  const odds=lookupOdds(total-1,hits,draw,take)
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
      '，匹配卡号 '+(result.targets.map(t=>displayId(t.card)).join('、')||'无')]
  })
  return lines.length?['检索按印刷名称和参数，仅扣除一张发动卡，其余随机，不考虑发动条件、变名、费用或后续弃牌。',...lines]:[]
}

// Show the cost of a single substitution. Keep every current card number and
// protect all recognized searches in the draft, including this source.
export function lookupSwap(db:Catalog,d:Deck,rule:Lookup,core:Card[],members:Card[]){
  const work=db.titles.get(d.series)
  if(!work||!d.cards[rule.source.id]||validate(db,d,true).length)return null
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
         others.some(other=>other.matches(remove)&&!other.matches(add)))continue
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
  const before=evaluateLookup(db,d,rule)
  if(!result||!before||result.hits!==before.hits+1||
     result.one.favorable===before.one.favorable&&result.full.favorable===before.full.favorable)return null
  return {...best,result}
}

// Build a separate, reversible variant for stranded searches. One pass per
// desired copy lets several sources share an addition before we spend another slot.
export function coverLookups(db:Catalog,original:Deck,core:Card[],members:Card[]){
  const inputs=deckLookups(db,original)
  const empty=inputs.flatMap(r=>r.parsed.rule&&r.result?.hits===0?[r.parsed.rule]:[])
  const work=db.titles.get(original.series)
  if(!empty.length||!work||validate(db,original,true).length)return null
  const theme=new Set(members),fixed=new Set(inputs.map(i=>i.card))
  const rules=inputs.flatMap(i=>i.parsed.rule?[i.parsed.rule]:[])
  const additions=work.cards.filter(c=>empty.some(r=>r.matches(c)))
  const steps:{add:Card;remove:Card}[]=[]
  const zero=(c:Card)=>c.cost===0&&c.ap===1&&c.gen>0&&c.kind!=='事件'
  let deck=original
  const hits=(rule:Lookup)=>evaluateLookup(db,deck,rule)!.hits
  for(let desired=1;desired<=2;desired++){
    for(const rule of empty){
      if(hits(rule)>=desired||steps.length>=6)continue
      const donors=tally(db,deck).entries.filter(e=>e.qty>=2&&e.card.kind!=='AP'&&!fixed.has(e.card)&&
        steps.every(s=>s.add!==e.card))
      const needed=empty.filter(r=>hits(r)<desired)
      let best:{add:Card;remove:Card;score:number;next:Deck}|null=null
      for(const add of additions){
        if(!rule.matches(add)||(deck.cards[add.id]||0)>=limitOf(add,deck.format))continue
        const covers=needed.filter(r=>r.matches(add)).length
        for(const {card:remove,qty} of donors){
          if(remove===add||remove.color!==add.color||zero(remove)&&!zero(add)||
            rules.some(r=>r.matches(remove)&&!r.matches(add)))continue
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
  const results=empty.map(rule=>({rule,result:evaluateLookup(db,deck,rule)!}))
  const diff=(fn:(c:Card)=>number)=>steps.reduce((n,s)=>n+fn(s.add)-fn(s.remove),0)
  return {deck,steps,results,theme:diff(c=>Number(theme.has(c))),triggered:diff(c=>Number(!!c.trigger)),cost:diff(c=>c.cost)}
}
