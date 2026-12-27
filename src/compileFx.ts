import type {Card} from './cards.ts'
import {evidenceFor} from './evidence.ts'
import {parseLookup,type Lookup} from './lookup.ts'
import {plainEffects} from './plainFx.ts'
import type {BattleFx,SearchFx} from './battleFx.ts'

const idsFor=(cards:Card[],test:(c:Card)=>boolean)=>cards.flatMap((c,i)=>test(c)?[i]:[])
const entry=/^(?:【登[場场][時时]】|\[登场时\]|登场时)[，、,:：]?$/
function search(rule:Lookup,cards:Card[],text:string):BattleFx[]{
  const {source,clause,draw:n,take,quota}=rule
  const at=text.indexOf(clause)
  const prefix=text.slice(0,at).split(/\s+\/\s+/).at(-1)!.trim()
  if(at<0||(!entry.test(prefix)&&(prefix||at!==0||source.kind!=='事件'&&evidenceFor(source))))return []
  const tail=text.slice(at+clause.length).split(/\s+\/\s+/)[0].replace(/[\s。，、,.]/g,'')
  const fx:SearchFx={op:'search',n,take,ids:idsFor(cards,rule.matches),rest:'bottom'}
  const bottom=/^(?:残りを望む順で(?:自分の)?山札の下に置く|(?:其餘|將剩餘)卡片(?:依|以|依照)(?:任意|期望)順序放置在(?:自己)?卡組下面|(?:将)?(?:其余|剩余)(?:的)?(?:卡片|牌)?(?:按任意顺序)?(?:放置在|置于|放回|放到|放在|置入|置|放)(?:自己)?(?:牌库|卡组)底(?:部)?|手札に加えない場合そのカードを自分の山札の上か下に置く)/
  const keep=/^(?:残りを望む順で自分の山札の上に置く|其余(?:卡片|牌)?(?:放回|置于)牌库顶)/
  const remove=/^(?:其餘(?:卡片)?放置在(?:場外|移除區)|残りを場外に置く|其余(?:卡片|牌)?(?:放入|置于)场外)/
  if(keep.test(tail))fx.rest='keep'
  if(remove.test(tail))fx.rest='discard'
  const extra=tail.replace(bottom,'').replace(keep,'').replace(remove,'')
  const follow:BattleFx[]=[]
  if(extra){
    if(/^(?:手札に加えた場合自分の手札を1枚場外に置く|若有加入手牌時?將1張自己的手牌放置在(?:場外|移除區)|(?:若|如果)(?:有)?(?:加入手牌|拿到牌|命中)(?:时|后)?(?:则)?弃(?:置)?1张(?:手)?牌)$/.test(extra))fx.onHit=1
    else if(extra==='若有加入手牌時將與加入手牌張數相同數量的自己的手牌放置在場外'){
      fx.perHit=true;fx.onHit=1
    }else if(/^自分の手札から〈[^〉]+〉と〈[^〉]+〉をそれぞれ1枚まで自分の場にレストで登場させる$/.test(extra)){
      fx.optionalDeploy=true
    }else if(extra==='この効果によってカードを2枚手札に加えた場合自分の手札を1枚場外に置く'&&take>=2){
      fx.minHit=2;fx.onHit=1
    }else if(/^(?:若沒有加入手牌時抽1張卡片|手札に加えなかった場合カードを1枚引く|若未命中抽1张牌)$/.test(extra))fx.onMiss=1
    else if(/^(?:抽1張卡片|カードを1枚引く|抽1张牌)$/.test(extra))follow.push({op:'draw',n:1})
    else if(extra==='自分のAPカードを1枚まで選びアクティブにする')follow.push({op:'charge',n:1})
    else return []
  }
  if(quota?.kind==='each')fx.groups=quota.groups.map(g=>idsFor(cards,g.matches))
  if(quota?.kind==='distinct'){
    const labels=new Map<string,number>()
    fx.unique=cards.map(c=>{
      const key=c.sourceId?c.name:c.original||c.name
      if(!labels.has(key))labels.set(key,labels.size)
      return labels.get(key)!
    })
  }
  return [fx,...follow]
}
function clearThreshold(c:Card,text:string):BattleFx[]{
  const body=text.trim().replace(/。$/,'')
  if(c.kind!=='事件'&&!/^【登[场場][时時]】/.test(body))return []
  const rest=body.replace(/^【登[场場][时時]】/,'')
  const m=rest.match(/^BP(\d+)以下の相手のフロントLのキャラを1枚(?:まで)?選び、退場させる$/)||
    rest.match(/^選擇(?:最多)?1張對手前線BP(\d+)以下的角色卡，使其退場$/)||
    rest.match(/^选择(?:最多)?1张对手前线BP(\d+)以下的角色卡，使其退场$/)
  const n=m?Number(m[1])/500:0
  return n>0&&n<=20&&Number.isInteger(n)?[{op:'clear',n}]:[]
}
export function compileFx(c:Card,cards:Card[]):BattleFx[]{
  if(c.kind==='AP')return []
  const e=evidenceFor(c),text=e?.detail.effect??c.effect??''
  const fx:BattleFx[]=[]
  // The profile bonus is an original rule. Only lower-cost, unambiguous
  // references are eligible. A matching unit in hand is never sufficient.
  if(e?.raid?.status==='exact'&&!e.raid.nameResolution){
    const keys=new Set(e.raid.lowerTargets)
    fx.push({op:'link',n:3,ids:idsFor(cards,target=>keys.has(target.official||target.id))})
  }
  const parsed=parseLookup(c)
  if(parsed?.rule)fx.push(...search(parsed.rule,cards,text))
  else if(!parsed){
    fx.push(...plainEffects(c),...clearThreshold(c,text))
  }
  // A failed or conditional lookup must not turn into an unrestricted draw.
  if(!fx.length&&(parsed||e?.body?.actions.includes('查看牌库顶')||
    /查看(?:自己|己方|自己的)?(?:牌库|卡组)(?:顶|顶部|上方)/.test(text)))fx.push({op:'defer'})
  return fx
}
