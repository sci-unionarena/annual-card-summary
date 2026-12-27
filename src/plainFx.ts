import type {Card} from './cards.ts'
import type {BattleFx} from './battleFx.ts'
import {evidenceFor} from './evidence.ts'

// This grammar describes only a whole immediate action in the training game.
// It never scans past a cost or drops an unknown suffix to obtain a match.
const entry=/^(?:【登[场場][時时]】|\[登[场場][时時]\]|登[场場][时時])[:,、]?/
const later=/^【(?:退[場场][時时]|攻[撃擊击][時时]|アタック時|ブロック時|防[御禦][時时]|起動メイン|[啟启][動动]主要)】/
const allColors='このカードの色と必要エナジーは、全ての色として扱う。'
function immediate(c:Card){
  if(c.kind==='AP')return ''
  const text=evidenceFor(c)?.detail.effect??c.effect??''
  const parts=text.normalize('NFKC').replace(/\s+/g,'').replace(/[−﹣]/g,'-').split('/')
  if(parts.some(s=>!s))return ''
  if(c.kind==='事件'){
    if(parts[0]===allColors)parts.shift()
    return parts.length===1?parts[0].replace(entry,''):''
  }
  const main=parts.filter(s=>entry.test(s))
  // Ignore clearly separate, later abilities. Extra entry abilities, modal
  // branches, passives and restrictions make the whole interpretation unsafe.
  if(main.length!==1||parts.some(s=>s!==main[0]&&!later.test(s)))return ''
  return main[0].replace(entry,'')
}

type Op='draw'|'discard'|'boost'|'assist'|'reduce'|'charge'
type Rule={op:Op;prefix:RegExp;self?:boolean}
const rules:Rule[]=[
  {op:'draw',prefix:/^カードを(\d+)枚引(?:く|き(?=、))/},
  {op:'draw',prefix:/^(?:自己|我方|己方)?抽(?:取)?(\d+|[一二两兩三四五六七八])[张張](?:卡片|卡牌|牌|卡)?/},
  {op:'discard',prefix:/^自分の手札を(\d+)枚場外に置く/},
  {op:'discard',prefix:/^將(\d+)張自己的手牌放置在場外/},
  {op:'discard',prefix:/^將自己的(\d+)張手牌置於場外/},
  {op:'discard',prefix:/^将(\d+)张(?:自己|己方|我方)的?手牌(?:放置在|置于|放入)场外/},
  {op:'discard',prefix:/^(?:自己|我方|己方)?[弃棄](?:掉|置)?(\d+|[一二两兩三四五六七八])[张張](?:手牌|卡片|卡牌|牌|卡)?/},
  // The training action resolves the printed "up to" AP refresh at its cap.
  {op:'charge',prefix:/^自分のAPカードを(\d+)枚(?:まで)?選び、アクティブにする/},
  {op:'charge',prefix:/^選擇最多(\d+)張自己的AP卡,(?:置為活動|將其轉為活動狀態)/},
  {op:'charge',prefix:/^將(\d+)張自己的AP卡置為活動/},
  {op:'charge',prefix:/^将(\d+)张自己的AP卡置为活动/},
  {op:'charge',prefix:/^选择最多(\d+)张自己的AP卡,(?:置为活动|将其转为活动状态)/},
  {op:'charge',prefix:/^(?:自己|我方|己方)?(?:恢复|回復|回复|获得|獲得)(\d+|[一二两兩三四五六七八])[点點]?(?:能量|能源)/},
  {op:'assist',prefix:/^自分の場の他のキャラを1枚(?:まで)?選び、このターン中、BP\+(\d+)/},
  {op:'boost',prefix:/^自分の場のキャラを1枚(?:まで)?選び、このターン中、BP\+(\d+)/},
  {op:'boost',prefix:/^このキャラはこのターン中、BP\+(\d+)/,self:true},
  {op:'reduce',prefix:/^相手の(?:フロントL|場)のキャラを1枚(?:まで)?選び、このターン中、BP-(\d+)/},
  {op:'assist',prefix:/^選擇最多1張(?:自己|我方)場上(?:其他的|的其他)角色卡?,(?:在這個回合中|此回合中),BP\+(\d+)/},
  {op:'boost',prefix:/^選擇最多1張(?:自己|我方)場上的角色卡?,(?:在這個回合中|此回合中),BP\+(\d+)/},
  {op:'boost',prefix:/^這張角色卡在這個回合中,BP\+(\d+)/,self:true},
  {op:'reduce',prefix:/^選擇最多1張對手(?:前線|場上)的角色卡?,(?:在這個回合中|此回合中),BP-(\d+)/},
  {op:'assist',prefix:/^选择(?:最多)?[一1][张名个](?:自己|我方|己方)场上(?:其他的|的其他)角色卡?,(?:在这个回合中|本回合中?|此回合中),?BP\+(\d+)/},
  {op:'boost',prefix:/^选择(?:最多)?[一1][张名个](?:自己|我方|己方)场上的?角色卡?,(?:在这个回合中|本回合中?|此回合中),?BP\+(\d+)/},
  {op:'reduce',prefix:/^选择(?:最多)?[一1][张名个](?:对手|对方|敌方)(?:前线|场上)的?角色卡?,(?:在这个回合中|本回合中?|此回合中),?BP-(\d+)/},
  {op:'boost',prefix:/^(?:(?:此|该|本|这张)角色(?:卡)?|自身)?(?:(?:在)?本回合(?:中)?,?)?BP\+(\d+)/,self:true},
  {op:'boost',prefix:/^(?:本回合,?)?(?:使|令)?(?:目标战线|本战线|该战线)?(?:自己|我方|己方)(?:场上|前线)?(?:的?(?:1|一)[名张个]角色卡?)?(?:本回合)?BP\+(\d+)/},
  {op:'assist',prefix:/^(?:本回合,?)?(?:使|令)?(?:自己|我方|己方)(?:场上)?(?:的)?(?:另[一1][名张个]|其他)角色卡?(?:本回合)?BP\+(\d+)/},
  {op:'reduce',prefix:/^(?:本回合,?)?(?:使|令)?(?:目标战线|本战线|该战线)?(?:对手|对方|敌方)(?:场上|前线)?(?:的?(?:1|一)[名张个]角色卡?)?(?:本回合)?BP-(\d+)/}
]

export function plainEffects(c:Card):BattleFx[]{
  let rest=immediate(c)
  const result:BattleFx[]=[]
  while(rest){
    if(result.length>=6)return []
    const rule=rules.find(r=>(!r.self||c.kind==='角色')&&r.prefix.test(rest))
    if(!rule)return []
    const {op,prefix}=rule,m=rest.match(prefix)!
    const raw=/^[两兩]$/.test(m[1])?2:Number(m[1])||'零一二三四五六七八'.indexOf(m[1])
    if(!Number.isSafeInteger(raw)||raw<1)return []
    const bp=op==='boost'||op==='assist'||op==='reduce'
    if(bp&&raw%500)return []
    const n=bp?Math.min(8,raw/500):raw
    // Leading discards are potential costs. Supporting them without checking
    // payment availability would let a player draw for free.
    if(n>8||(op==='discard'&&result.at(-1)?.op!=='draw'))return []
    result.push({op,n})
    rest=rest.slice(m[0].length)
    if(!rest||/^[。.]$/.test(rest))break
    const bridge=rest.match(/^(?:[,。、;.](?:然后|接着|再|并|並)?|然后|接着|再|并|並)/)
    if(!bridge||bridge[0].length===rest.length)return []
    rest=rest.slice(bridge[0].length)
  }
  return result
}
