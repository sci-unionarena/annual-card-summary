import type {Card} from './cards.ts'
import {evidenceFor} from './evidence.ts'
import {ways,answer} from './exact.ts'
import type {Lookup} from './lookup.ts'

type Group={label:string;matches:(c:Card)=>boolean}
export type Quota={kind:'each';groups:Group[]}|{kind:'distinct'}
export type Bin={mask:number;qty:number;label:string}
type Target=(source:Card,label:string,start:number,jp:boolean)=>Pick<Group,'matches'>|{reason:string}
export const quotaMode=(rule:Lookup)=>rule.quota?.kind==='each'?'各取一张':rule.quota?'不同卡名':'普通'
const eachJP=/自分の山札の上から(\d+)枚見る[。、]その中から([^。/]+?)をそれぞれ1枚まで公開し手札に加える/g
const eachTC=/查看(\d+)張自己卡組上面的卡片[。，](?:公開其中|從其中公開|從中公開)(?:最多各1張([^。/]+?)|([^。/]+?)(?:各最多|最多各)1張)並加入手牌/g
const eachCN=/查看(?:自己|己方|自己的)?(?:牌库|卡组)(?:顶|顶部|上方)(\d+)张(?:牌|卡片)?[。，](?:公开|选择|选取|将)其中(?:最多各1张([^。/]+?)|([^。/]+?)各最多1张)(?:并)?加入手牌/g
const diffJP=/自分の山札の上から(\d+)枚見る[。、]その中から異なるカード名の([^。/]+?)をそれぞれ1枚ずつ合計(\d+)枚まで公開し手札に加える/g
const diffExcept=/自分の山札の上から(\d+)枚見る[。、]その中から(〈[^〉]+〉)以外の、異なるカード名のキャラカードを(\d+)枚まで公開し手札に加える/g
const diffTC=/查看(\d+)張自己卡組上面的卡片[。，]公開其中最多(\d+)張，卡片名稱各不相同且不具備(［特徵：[^］]+］)的角色卡並加入手牌/g
const diffNameTC=/查看(\d+)張自己卡組上面的卡片[。，](?:公開其中|從中公開|從其中公開)最多(\d+)張不同卡片名稱的([^。/]+?)並加入手牌/g
const diffCN=/查看(?:自己|己方|自己的)?(?:牌库|卡组)(?:顶|顶部|上方)(\d+)张(?:牌|卡片)?[。，](?:公开|选择|选取|将)其中最多(\d+)张(?:卡名|名称)(?:各不相同|不同)的([^。/]+?)(?:并)?加入手牌/g

// Split on conjunctions only outside quoted names, traits and alternatives.
// JS slice offsets are kept intact until conversion to source evidence code points.
function splitGroups(text:string,jp:boolean){
  const pairs:Record<string,string>={'〈':'〉','［':'］','〔':'〕','「':'」','【':'】'}
  const result:{label:string;offset:number}[]=[],stack:string[]=[]
  let offset=0
  for(let i=0;i<text.length;i++){
    const ch=text[i]
    if(Object.hasOwn(pairs,ch))stack.push(pairs[ch])
    else if(stack.length&&ch===stack.at(-1))stack.pop()
    else if(!stack.length&&(jp?ch==='と':'、與与和'.includes(ch))){
      result.push({label:text.slice(offset,i),offset})
      offset=i+1
    }
  }
  if(stack.length)return []
  result.push({label:text.slice(offset),offset})
  return result
}

export function parseQuota(source:Card,text:string,parse:Target):{rule:Lookup}|{reason:string}|null{
  const found=[eachJP,eachTC,eachCN,diffJP,diffExcept,diffTC,diffNameTC,diffCN]
    .flatMap(pattern=>Array.from(text.matchAll(pattern),m=>({pattern,m})))
  if(!found.length)return null
  if(found.length!==1)return {reason:'多段检索需分步处理'}
  const {pattern,m}=found[0],clause=m[0],draw=+m[1]
  const jp=clause.startsWith('自分')
  const local=(c:Card)=>c.series===source.series&&c.kind!=='AP'
  const offset=(s:string)=>m.index!+clause.indexOf(s)
  const finish=(take:number,label:string,quota:Quota,f:Group['matches'])=>{
    if(draw>25||take<1||draw<take)return {reason:'查看张数与配额不符'}
    return {rule:{source,draw,take,label,quota,clause,matches:(c:Card)=>local(c)&&f(c)}}
  }
  if(pattern===diffJP||pattern===diffCN||pattern===diffNameTC){
    const label=m[jp?2:3]
    const target=parse(source,label,offset(label),jp)
    if('reason' in target)return target
    return finish(+m[jp?3:2],label,{kind:'distinct'},target.matches)
  }
  if(pattern===diffExcept||pattern===diffTC){
    const tag=m[jp?2:3],token=tag.slice(jp?1:4,-1)
    const evidence=evidenceFor(source)
    const from=Array.from(text.slice(0,offset(tag)+tag.indexOf(token))).length
    const ref=evidence?.references?.find(r=>r.start===from&&r.label===token&&r.section==='effect'&&
      r.mode===(jp?'name':'trait')&&r.risks.every(flag=>flag==='excluded'||flag==='negative'))
    if(evidence&&(!ref||!ref.targets.length&&!ref.sameNumber))return {reason:'排除条件缺少明确引用'}
    const ids=new Set(ref?.targets)
    if(ref?.sameNumber)ids.add(evidence!.id)
    const excluded=(c:Card)=>ref?ids.has(c.official||c.id):jp?c.name===token:c.traits.includes(token)
    return finish(+m[jp?3:2],tag+' 以外的角色',{kind:'distinct'},c=>c.kind==='角色'&&!excluded(c))
  }
  const label=m[2]||m[3],groups:Group[]=[]
  const parts=splitGroups(label,jp)
  if(parts.length<2||parts.length>3)return {reason:'分组边界或配额不明确'}
  for(const part of parts){
    const raw=part.label
    const trait=raw.match(/^擁有「([^」]+)」特徵以外的卡片$/)
    const color=raw.match(/^【レイド】を持つ([黄赤青緑紫])以外のカード$/)
    if(trait&&groups.length===1&&groups[0].label==='［特徵：'+trait[1]+'］的卡片'){
      const positive=groups[0].matches
      groups.push({label:raw,matches:c=>local(c)&&!positive(c)})
    }else if(color&&evidenceFor(source)){
      const omit='黄红蓝绿紫'['黄赤青緑紫'.indexOf(color[1])]
      groups.push({label:raw,matches:c=>local(c)&&!!evidenceFor(c)?.raid&&c.color!==omit})
    }else{
      const wrapped=raw.startsWith('〔')&&raw.endsWith('〕')
      const term=wrapped?raw.slice(1,-1):raw
      const target=parse(source,term,offset(label)+part.offset+Number(wrapped),jp)
      if('reason' in target)return target
      groups.push({label:term,matches:c=>local(c)&&target.matches(c)})
    }
  }
  return finish(groups.length,label,{kind:'each',groups},c=>groups.some(g=>g.matches(c)))
}

const nameKey=(c:Card)=>c.sourceId?c.name:c.original||c.name
export function quotaBins(rule:Lookup,entries:{card:Card;qty:number}[]){
  const quota=rule.quota
  if(!quota)return []
  const bins=new Map<string,Bin>()
  for(const {card,qty} of entries){
    const count=qty-Number(rule.source.id===card.id)
    if(!count)continue
    const mask=quota.kind==='each'?quota.groups.reduce((n,g,i)=>n|(Number(g.matches(card))<<i),0):0
    const key=quota.kind==='each'?String(mask):nameKey(card)
    const label=quota.kind==='each'?['A','B','C'].filter((_,i)=>mask&(1<<i)).join(' + '):key
    if(!bins.has(key))bins.set(key,{mask,label,qty:0})
    bins.get(key)!.qty+=count
  }
  return Array.from(bins.values())
}

// A state is a bit set of all subsets of slots that can already be filled.
// E.g. a single A/B card reaches {}, {A}, {B}, but cannot reach {A,B}.
// Each draw contributes exactly once regardless of how many matchings exist.
function addCopy(state:number,mask:number,all:number){
  let out=state
  for(let s=0;s<all;s++)if(state&(1<<s)){
    for(let b=1;b<=all;b*=2)if((mask&b)&&!(s&b))out|=1<<(s|b)
  }
  return out
}
export function quotaFull(n:number,draw:number,take:number,quota:Quota,bins:Bin[]){
  const each=quota.kind==='each',all=each?(1<<take)-1:0
  if(![n,draw,take].every(Number.isSafeInteger)||n>50000||draw>n||draw>25||take<1||take>draw||
    each&&(take>3||quota.groups.length!==take))return null
  let rest=n
  let dp=Array.from({length:draw+1},()=>new Map<number,bigint>())
  dp[0].set(each?1:0,1n)
  for(const {qty,mask} of bins){
    if(!Number.isSafeInteger(qty)||qty<0||qty>rest||each&&(!Number.isInteger(mask)||mask<1||mask>all))return null
    if(!qty)continue
    rest-=qty
    const next=dp.map(()=>new Map<number,bigint>())
    const count=Array.from({length:Math.min(qty,draw)+1},(_,i)=>ways(qty,i))
    for(let used=0;used<=draw;used++)for(const [state,weight] of dp[used]){
      let to=state
      for(let i=0;i<count.length&&used+i<=draw;i++){
        if(i)to=each?addCopy(to,mask,all):Math.min(take,state+1)
        const row=next[used+i]
        row.set(to,(row.get(to)??0n)+weight*count[i])
      }
    }
    dp=next
  }
  let success=0n
  for(let used=take;used<=draw;used++)for(const [state,weight] of dp[used]){
    if(each?state&(1<<all):state===take)success+=weight*ways(rest,draw-used)
  }
  return answer(success,ways(n,draw))
}

// Exchanging an eligible card for another must preserve every slot that the
// outgoing card can fill, including an overlap or a distinct printed name.
export function preservesTarget(rule:Lookup,remove:Card,add:Card){
  if(!rule.matches(remove))return true
  if(!rule.matches(add))return false
  if(rule.quota?.kind==='each')return rule.quota.groups.every(g=>!g.matches(remove)||g.matches(add))
  return !rule.quota||nameKey(remove)===nameKey(add)
}

// Count how many slots in one or two complete sets can actually be filled.
// Process each physical card once. Moving an already assigned card to another
// slot is allowed, while reusing the same card for both slots is not.
export function coverage(rule:Lookup,bins:Bin[],copies:number,add?:Card){
  if(rule.quota?.kind!=='each')throw Error('缺少分组条件')
  const groups=rule.quota.groups
  const masks=bins.flatMap(b=>Array(Math.min(copies*groups.length,b.qty)).fill(b.mask) as number[])
  if(add)masks.push(groups.reduce((m,g,i)=>m|Number(g.matches(add))<<i,0))
  const owners=Array(copies*groups.length).fill(-1) as number[]
  function assign(index:number,seen:Set<number>):boolean{
    for(let j=0;j<owners.length;j++){
      if(seen.has(j)||!(masks[index]&(1<<(j%groups.length))))continue
      seen.add(j)
      if(owners[j]<0||assign(owners[j],seen)){
        owners[j]=index
        return true
      }
    }
    return false
  }
  let filled=0
  for(let i=0;i<masks.length&&filled<owners.length;i++)if(assign(i,new Set()))filled++
  return filled
}
