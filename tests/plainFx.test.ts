import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeCatalog,type Card} from '../src/cards.ts'
import {installEvidence,type Evidence} from '../src/evidence.ts'
import {plainEffects} from '../src/plainFx.ts'

function base(){
  return makeCatalog([['LAB-1','试验','試験','角色','红',1,1,2000,1,'',[],[],[['P/LAB-1','U',0]],'']],
    [['LAB','测试','Lab','']])
}
const sample=base().all[0]
const fx=(effect:string,kind:Card['kind']='角色')=>plainEffects({...sample,kind,effect})
const draw={op:'draw',n:1},discard={op:'discard',n:1},boost={op:'boost',n:2}

test('明确登场或事件才执行，从左到右抽牌、强制弃牌、回能',()=>{
  assert.deepEqual(fx('【登場時】カードを1枚引き、自分の手札を1枚場外に置く。'),[draw,discard])
  assert.deepEqual(fx('【登場時】抽1張卡片，並將1張自己的手牌放置在場外。'),[draw,discard])
  assert.deepEqual(fx('登场时：抽两张牌，然后弃置 1 张手牌。恢复 ２ 点能量。'),[{op:'draw',n:2},discard,{op:'charge',n:2}])
  assert.deepEqual(fx('カードを1枚引き、自分の手札を1枚場外に置く。自分のAPカードを1枚まで選び、アクティブにする。','事件'),[draw,discard,{op:'charge',n:1}])
  assert.deepEqual(fx('選擇最多2張自己的AP卡，置為活動。','事件'),[{op:'charge',n:2}])
  assert.deepEqual(fx('抽 1 张。','事件'),[draw])
  assert.deepEqual(fx('抽 1 张。'),[])
  assert.deepEqual(fx('登场时抽 1 张。','AP'),[])
})

test('战力增减按每 500 一点换算，其他己方角色需要该路已有战力',()=>{
  assert.deepEqual(fx('登场时，选择1名我方场上的角色，本回合BP+1000。'),[boost])
  assert.deepEqual(fx('【登場時】自分の場の他のキャラを1枚まで選び、このターン中、BP+1000。'),[{op:'assist',n:2}])
  assert.deepEqual(fx('【登場時】選擇最多1張我方場上的其他角色，此回合中，BP+500。'),[{op:'assist',n:1}])
  assert.deepEqual(fx('【登场时】目标战线敌方BP－1500。自身BP＋1000。'),[{op:'reduce',n:3},boost])
  assert.deepEqual(fx('【登場時】選擇最多1張對手前線的角色卡，在這個回合中，BP-5000。'),[{op:'reduce',n:8}])
  for(const s of ['敌方BP+1000','己方BP-500','BP+750','本回合全部角色BP+500','选择1名敌方前线BP1500以上的角色，本回合BP-1000'])assert.deepEqual(fx('登场时，'+s),[])
})

test('不跳过支付、时点、触发、条件、分支或不支持的后缀，也不把检索当抽卡',()=>{
  for(const s of [
    '攻击时抽1张','登场时，对方抽1张。','对手登场时抽1张牌。','【登場時】相手はカードを1枚引く。',
    '登场时若场上有两张角色抽2张。','【登場時】【若在能源線時】抽1張卡片。','登场时，支付 1AP。抽 1 张。',
    '登场时弃置一张手牌，再抽2张。','登场时，抽2张。可以弃一张手牌。','登场时，抽1张，并将一张牌放回牌库顶。',
    '登场时，抽1张，若满足条件则抽2张。','登场时，抽1张。 / 登场时再抽2张。','登场时，抽1张。 / 支付 1 AP。',
    '【登場時】カードを1枚引き、自分の手札を1枚裏向きでこのキャラの下に置く。','【登場時】查看3張自己卡組上面的卡片，將其中1張加入手牌。'
  ])assert.deepEqual(fx(s),[],s)
  assert.deepEqual(plainEffects({...sample,effect:'',extraTrigger:'抽1张'}),[])
  assert.deepEqual(fx('【登場時】抽1張卡片。 / 【退場時】抽2張卡片。'),[draw])
})

test('整数和指令数都有限制，拒绝截断',()=>{
  for(const n of ['一二','9','99','0','0.5','-1','X'])assert.deepEqual(fx('登场时抽'+n+'张。'),[])
  assert.deepEqual(fx('登场时'+'抽1张。'.repeat(6)),Array(6).fill(draw))
  assert.deepEqual(fx('登场时'+'抽1张。'.repeat(7)),[])
})

test('内置印刷正文优先于简析，不从触发栏取即时动作',()=>{
  const db=base(),c=db.all[0],printing=c.prints[0].code
  c.reviewed=true
  c.effect='登场时抽1张。'
  const fact={timings:[],actions:['抽牌'],costs:[],conditions:[],zones:[],limitations:[],keywords:[],
    review:false,evidence:[{field:'actions' as const,label:'抽牌',start:0,end:1}]}
  const row:Evidence={
    id:c.id,name:c.name,work:c.series,type:c.kind,language:'jp',status:'both',
    index:{...c,triggerType:''},raid:null,conflicts:[],life:fact,body:fact,review:[],
    detail:{id:c.id,printing,generatedEnergy:'【赤】',attribute:'-',effect:'【登場時】カードを2枚引く。',trigger:'カードを3枚引く。',
      url:'https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no='+printing}
  }
  installEvidence(db,[row],true)
  assert.deepEqual(plainEffects(c),[{op:'draw',n:2}])
})
