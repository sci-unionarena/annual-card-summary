import {type Catalog,type Deck, artOf,validate,tally} from './cards.ts'

export type ParseResult={deck:Deck|null;errors:string[]}
export function title(s:unknown,defaultName='未命名卡组'){
  return typeof s==='string'?Array.from(s.replace(/[\x00-\x1f\x7f]/g,' ').trim()).slice(0,40).join('')||defaultName:defaultName
}
export function textList(db:Catalog,deck:Deck){
  const s=tally(db,deck)
  const lines=['# '+deck.name,'# '+db.titles.get(deck.series)?.name+' ['+deck.series+'] · '+(deck.format==='asia'?'亚洲限卡':'基础规则'),'# 主卡组 '+s.total+'/50']
  for(const {card,qty} of s.entries.filter(e=>e.card.kind!=='AP'))lines.push(qty+' '+(card.sourceId||artOf(card,deck.art[card.id]).code)+' '+card.name)
  lines.push('# 行动点卡 '+s.ap+'/3'+(s.ap<3?'（另备 '+(3-s.ap)+' 张通用 AP）':''))
  for(const {card,qty} of s.entries.filter(e=>e.card.kind==='AP'))lines.push(qty+' '+(card.sourceId||artOf(card,deck.art[card.id]).code)+' '+card.name)
  return lines.join('\n')
}
export function jsonList(deck:Deck){
  return JSON.stringify({version:1,name:deck.name,series:deck.series,format:deck.format,cards:deck.cards,art:deck.art},null,2)
}
// Whitelist fields from imported or stored data, then run the same construction
// checks as for manual edits. Never interpret card names or files as markup.
export function readDeck(db:Catalog,v:unknown):ParseResult{
  const reject=(e:string):ParseResult=>({deck:null,errors:[e]})
  if(!v||typeof v!=='object')return reject('牌表应为一个卡组对象')
  const obj=v as Record<string,unknown>
  if(!obj.cards||Array.isArray(obj.cards)||typeof obj.cards!=='object'||!Object.keys(obj.cards).length && !obj.series)return reject('找不到卡组内容')
  if(obj.version!==undefined && obj.version!==1)return reject('暂不支持此版本的卡组文件')
  const series=String(obj.series||Object.keys(obj.cards)[0]?.slice(0,3)||'').toUpperCase()
  if(!db.titles.has(series))return reject('未识别作品代码')
  const deck:Deck={name:title(obj.name),series,format:obj.format==='basic'?'basic':'asia',cards:{},art:{}}
  for(const [key,val] of Object.entries(obj.cards)){
    if(!db.byId.has(key))return reject('未收录卡号 '+key.slice(0,35))
    if(typeof val!=='number' || !Number.isInteger(val)||val<1||val>50)return reject(key+' 数量无效')
    deck.cards[key]=val
    const print=obj.art&&typeof obj.art==='object'?(obj.art as Record<string,unknown>)[key]:undefined
    if(print!==undefined){
      if(typeof print!=='string')return reject('版本格式无效')
      deck.art[key]=print
    }
  }
  const errors=validate(db,deck)
  return {deck:errors.length?null:deck,errors}
}
function pack(s:string){
  const bytes=new TextEncoder().encode(s)
  return btoa(Array.from(bytes,b=>String.fromCharCode(b)).join('')).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}
function unpack(s:string){
  if(!/^[a-zA-Z\d_-]{1,8000}$/.test(s))throw new Error()
  return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')), c=>c.charCodeAt(0)))
}
export function deckCode(deck:Deck){
  const entries=Object.entries(deck.cards).map(([id,n])=>[id.includes('~')?id:deck.art[id]||id,n])
  return 'UA1.'+pack(JSON.stringify([deck.series,deck.name,deck.format==='basic'?1:0,entries]))
}
export function parseList(db:Catalog,raw:string,format:Deck['format']='asia'):ParseResult{
  const reject=(e:string):ParseResult=>({deck:null,errors:[e]})
  if(typeof raw!=='string'||raw.length>100000)return reject('文件太大，请导入 100 KB 以内的牌表')
  let s=raw.trim()
  if(!s)return reject('请先粘贴牌表或选择卡组文件')
  if(s.startsWith('{')){
    try{return readDeck(db,JSON.parse(s))}catch{return reject('JSON 文件格式不正确')}
  }
  if(s.includes('#deck=UA1.'))s=s.split('#deck=')[1].split(/[\s&]/)[0]
  if(s.startsWith('UA1.')){
    try{
      const [series,name,mode,lines]=JSON.parse(unpack(s.slice(4)))
      if(!Array.isArray(lines)||lines.length>53||typeof name!=='string')throw new Error()
      const cards:Record<string,number>={},art:Record<string,string>={}
      for(const [key,qty] of lines){
        if(typeof key!=='string'||typeof qty!=='number'||!Number.isInteger(qty)||qty<=0||qty>50)throw new Error()
        const id=key.split('/').at(-1)!.replace(/★|_p\d+$/g,'').replace('_AP','-AP')
        if(!db.byId.has(id))return reject('组牌码中有未收录的卡号 '+id.slice(0,32))
        cards[id]=(cards[id]??0)+qty
        if(key.includes('/'))art[id]=key
      }
      return readDeck(db,{series,name,format:mode?'basic':'asia',cards,art})
    }catch{return reject('组牌码无效或不完整，请重新复制')}
  }
  let series='',givenSeries='',apCode='',name='导入的卡组'
  const cards:Record<string,number>={},art:Record<string,string>={}
  const errors:string[]=[]
  for(const [index,line] of s.split(/\r?\n/).entries()){
    const l=line.normalize('NFKC').trim()
    if(!l||l.startsWith('//'))continue
    if(l.startsWith('#')){
      if(index===0)name=title(line.trim().slice(1))
      else if(l.match(/\[([a-z\d]{3,20})\]\s*·\s*(亚洲限卡|基础规则)/i)){
        givenSeries=l.match(/\[([a-z\d]{3,20})\]\s*·/i)![1].toUpperCase()
        format=l.includes('基础规则')?'basic':'asia'
      }
      continue
    }
    if(/^(主卡组|主卡|行动点卡|角色|事件|场地|AP|main deck)[\s:0-9/张]*$/i.test(l))continue
    if(/^(卡组名|卡组名称|deck name)\s*:/i.test(l)){name=title(l.slice(l.indexOf(':')+1)); continue}
    const fail=(reason:string)=>{if(errors.length<6)errors.push('第 '+(index+1)+' 行 · '+reason)}
    if(givenSeries.length>3){
      const w=db.titles.get(givenSeries)
      if(!w)return reject('请先导入该牌组使用的全卡表')
      const input=l.match(/^(\d+)\s+(.+)$/)
      const c=input&&w.cards.concat(w.apCards).find(t=>input[2]===t.sourceId?.normalize('NFKC')||input[2]===(t.sourceId+' '+t.name).normalize('NFKC'))
      if(c&&input){
        const qty=Number(input[1])
        if(!Number.isInteger(qty)||qty<1||qty>50){fail('数量无效');continue}
        cards[c.id]=(cards[c.id]??0)+qty
        continue
      }
    }
    // Both "4 UA30BT/ARK-1-042" and "ARK-1-042 x4" are accepted.
    const pat=/(?:([A-Z]{2}\d{2}[A-Z]{2}|UAPR|UAPB|PCPR)\/)?([A-Z][A-Z\d]{2}[-_](?:[\dP]-)?(?:AP\d{2}|\d{3}))(?:[s★☆]+)?(_p\d+)?/ig
    const found=[...l.matchAll(pat)]
    if(found.length!==1){fail(found.length?'请每行填写一种卡号':'未识别卡号');continue}
    const match=found[0]
    const id=match[2].toUpperCase().replace('_AP','-AP')
    const card=db.byId.get(id)
    if(!card){fail('未收录 '+id);continue}
    const before=l.slice(0,match.index).trim()
    const after=l.slice(match.index!+match[0].length).trim()
    const pre=before.match(/^(?:[x×*]\s*)?(\d+)\s*(?:[x×*张,:])?$/i)
    const isName=after===card.name.normalize('NFKC') || after===card.original.normalize('NFKC')
    const suffix=isName?null:after.match(/(?:^|[\s,:])(?:[x×*]\s*)(\d+)(?:\s*张)?$/i)||
      after.match(/^[x×*,:]?\s*(\d+)\s*(?:张)?$/i)||
      after.match(/(?:^|\s)(\d+)\s*张$/)
    if(before && !pre && /[\d+\-×*]/.test(before)){fail('数量格式无效');continue}
    if(!pre&&!suffix&&!isName&&/^[x×*:+\-\d]/i.test(after)){fail('数量格式无效');continue}
    if(pre&&suffix&&Number(pre[1])!==Number(suffix[1])){fail('前后数量不一致');continue}
    const qty=Number(pre?.[1]||suffix?.[1]||1)
    if(!Number.isSafeInteger(qty)||qty<1||qty>50){fail('数量无效');continue}
    if(card.kind!=='AP'){
      if(series && series!==card.series){fail('主卡组不能混合不同作品');continue}
      series=card.series
    }else apCode=card.series
    cards[id]=(cards[id]??0)+qty
    const printing=card.prints.find(p=>p.code.toUpperCase()===match[0].toUpperCase())
    if(printing&&!art[id])art[id]=printing.code
  }
  if(errors.length)return {deck:null,errors}
  if(!Object.keys(cards).length)return reject('没有可导入的卡牌')
  return readDeck(db,{series:givenSeries||series||apCode,name,cards,art,format})
}
export function download(file:string,data:Blob|string,mime='text/plain;charset=utf-8'){
  const url=URL.createObjectURL(typeof data==='string'?new Blob([data],{type:mime}):data)
  const a=document.createElement('a');a.download=file.replace(/[\\/:*?"<>|]/g,'_');a.href=url
  document.body.appendChild(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export async function copy(value:string){
  try{await navigator.clipboard.writeText(value);return true}catch{
    const field=document.createElement('textarea')
    field.value=value;field.style.cssText='position:fixed;left:0;top:0;opacity:0;pointer-events:none'
    ;(document.querySelector('dialog[open]')||document.body).appendChild(field)
    field.select()
    let result=false
    try{result=document.execCommand('copy')}catch{}finally{field.remove()}
    return result
  }
}
