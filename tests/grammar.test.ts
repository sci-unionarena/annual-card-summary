import {test} from 'node:test'
import assert from 'node:assert/strict'
import {makeCatalog,type Card} from '../src/cards.ts'
import {installEvidence,type Evidence} from '../src/evidence.ts'
import {parseLookup} from '../src/lookup.ts'

function catalog(){
  const rows=['巡回','苹果','星或海','蓝潮','甲','乙'].map((name,i)=>{
    const id='LAB-'+i
    return [id,name,name,i===4?'事件':'角色',i===3?'蓝':'红',i,1,i*1000,1,i===1?'GET':'',
      i<3?['航线']:[],i===2?['突袭']:[],[['X/'+id,'C',0]],'']
  })
  return makeCatalog(rows,[['LAB','本地','Lab','']])
}

function matching(cards:Card[],effect:string){
  const rule=parseLookup({...cards[0],effect})?.rule
  assert(rule,effect)
  return cards.filter(rule.matches).map(c=>c.name)
}

test('繁中倒序、列举标点和组合限定只作用在对应括号内',()=>{
  const {all}=catalog()
  assert.deepEqual(matching(all,'查看自己卡組上面的4張卡片，公開其中最多1張〈苹果〉、〈星或海〉或〈甲〉並加入手牌。'),['苹果','星或海','甲'])
  assert.deepEqual(matching(all,'查看5張自己卡組上面的卡片。從中公開最多1張能源需求2以下的紅色〔［特徵：航线］卡片或事件卡〕並加入手牌。'),['巡回','苹果','星或海'])
  assert.deepEqual(matching(all,'查看5張自己卡組上面的卡片。公開最多1張原始BP3500以下且不具備特徵的角色卡並加入手牌。'),['蓝潮'])
  assert.deepEqual(matching(all,'查看3張自己卡組上面的卡片。從其中公開最多1張擁有【獲得觸發】的角色卡並加入手牌。'),['苹果'])
})

test('日文多种语序处理突袭、无特征和无触发，放回顶部后检查同一张牌',()=>{
  const {all}=catalog()
  assert.deepEqual(matching(all,'自分の山札の上から5枚見て、【レイド】を持つカードを1枚まで公開して手札に加える。'),['星或海'])
  assert.deepEqual(matching(all,'自分の山札の上から5枚見る。その中から特徴を持たず【レイド】を持たないキャラカードを1枚まで自分の手札に加える。'),['蓝潮','乙'])
  assert.deepEqual(matching(all,'自分の山札の上から1枚を見て、そのカードを自分の山札の上に置く。そのカードが【トリガー】を持たない［特徴：航线］の場合、公開し手札に加えてもよい。'),['巡回','星或海'])
})

test('无条件入手不引入后续费用和卡名条件，变动数量和不明确的排除范围不估算',()=>{
  const {all}=catalog()
  const t='查看3張自己卡組上面的卡片，將其中1張加入手牌。若有能源需求4以上的〈甲〉時，抽1張卡片。'
  assert.equal(matching(all,t).length,all.length)
  assert.equal(matching(all,'自分の山札の上から2枚見る。その中から1枚を手札に加え、残りを場外に置く。').length,all.length)
  for(const effect of [
    '查看自己卡組上面的『3張』卡片，公開其中最多1張角色卡並加入手牌。若有條件，則改為查看『5張』。',
    '自分の山札の上から4枚見る。その中から〈苹果〉以外のキャラカードか〈甲〉を1枚まで公開し手札に加える。',
    '查看3張自己卡組上面的卡片。將其中1張放置在場外。從自己場外將1張加入手牌。',
    '查看5張自己卡組上面的卡片。公開其中最多1張『〈甲〉或〈乙〉』並加入手牌。若條件成立，改為『角色卡』。'
  ])assert(!parseLookup({...all[0],effect})?.rule)
})

test('引用按 Unicode 原始位置和字段校验，多个名字子串取并集，忽略其他句的同名引用',()=>{
  const db=catalog(),[source,first,second,third]=db.all
  const effect='𠮷。查看4張自己卡組上面的卡片。從中公開最多1張卡片名稱包含「苹」或「海」的紅色角色卡並加入手牌。'
  const labels=['查看牌库顶','加入手牌']
  const printing=source.prints[0].code
  const row:Evidence={
    id:source.id,name:source.name,work:source.series,type:source.kind,language:'jp',status:'effect_only',
    index:{...source,triggerType:''},raid:null,conflicts:[],life:null,review:[],
    detail:{id:source.id,printing,generatedEnergy:'【赤】',attribute:'航线',effect,trigger:'-',url:'https://www.unionarena-tcg.com/jp/cardlist/detail_iframe.php?card_no='+printing},
    body:{timings:[],actions:labels,costs:[],conditions:[],zones:[],limitations:[],keywords:[],review:false,
      evidence:labels.map((label,i)=>({field:'actions',label,start:i?Array.from(effect).length-5:2,end:i?Array.from(effect).length-1:4}))},
    references:['苹','海'].map((label,i)=>{
      const start=Array.from(effect).indexOf(label)
      return {start,end:start+1,label,section:'effect',mode:'contains',risks:[],sameNumber:false,
        targets:i?[first.id,second.id,third.id]:[first.id]}
    })
  }
  installEvidence(db,[row],true)
  const rule=parseLookup(source)?.rule
  assert(rule)
  assert.deepEqual(db.all.filter(rule.matches),[first,second])
  row.references![0].section='trigger'
  assert(parseLookup(source)?.reason)
})
