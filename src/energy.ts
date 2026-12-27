import type {Evidence} from './evidence.ts'

// Parse only the generated-energy field. A plus is a modifier, never a color.
export function readEnergy(icon:string){
  const v=icon.normalize('NFKC').replace(/\s/g,'').replace(/−/g,'-')
    .replace(/[赤紅]/g,'红').replace(/[青藍]/g,'蓝').replace(/黃/g,'黄').replace(/[緑綠]/g,'绿')
  if(v==='-')return {count:0,color:'',variable:false}
  if(v==='【+】'||v==='[+]')return {count:0,color:'',variable:true}
  const parts=v.match(/【[^【】]+】|\[[^\[\]]+\]/g)
  if(!parts||parts.join('')!==v)return null
  let units=''
  for(const part of parts){
    const body=part.slice(1,-1).replace(/[+±-]$/,'')
    if(/^[红蓝黄绿紫全]{1,3}$/.test(body))units+=body
    else if(/^[红蓝黄绿紫全][1-3]$/.test(body))units+=body[0].repeat(+body[1])
    else return null
  }
  if(units.length>3)return null
  return {count:units.length,color:[...new Set(units)].sort().join(''),variable:/[+±-]/.test(v)}
}

export function resolveEnergy(r:Evidence){
  const d=r.detail,alternate=r.energyComparison
  const parsed=readEnergy(d.generatedEnergy)
  if(!parsed)throw Error('产能图标无法识别　'+r.id)
  let selected=parsed
  if(alternate){
    const jp=readEnergy(alternate.jp),tc=readEnergy(alternate.tc)
    const url=new URL(alternate.url)
    if(!jp||!tc||alternate[r.language]!==d.generatedEnergy||
        url.origin!=='https://www.unionarena-tcg.com'||url.pathname!=='/jp/cardlist/detail_iframe.php'||
        url.searchParams.get('card_no')!==d.printing||[...url.searchParams].length!==1||
        jp.count!==alternate.count||jp.color!==alternate.color)
      throw Error('日版产能与印刷编号或图标不符　'+r.id)
    selected=jp
  }
  const changed=selected.count!==r.index.gen
  const base='基础产能 '+selected.count+' 点'+(selected.count?'（'+selected.color+'）':'')
  let note=''
  if(alternate)note='产能有版本差异。繁中 '+alternate.tc+'，日版 '+alternate.jp+'，此卡库采用日版'+base+'。'
  else if(changed)note='筛选索引为 '+r.index.gen+' 点，详情 '+d.generatedEnergy+'，采用'+base+'。'
  if(selected.variable)note+=(note?'':base+'。')+'加减量取决于卡文，未计入基础产能。'
  return {...selected,changed,note}
}
