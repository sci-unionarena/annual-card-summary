import {unzipSync, strFromU8} from 'fflate'
export type Sheet={name:string; rows:unknown[][]}
const MAX_ROWS=30000
const MAX_COLS=200
export const FILE_LIMIT=16*1024*1024
const fail=(msg:string):never=>{throw Error(msg)}
const read=(s:string)=>{
  if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('不接受带外部引用的工作表')
  const doc=new DOMParser().parseFromString(s,'application/xml')
  if(doc.getElementsByTagNameNS('*','parsererror').length)throw Error('表格 XML 格式错误，请用 Excel 另存为标准 .xlsx 后重试')
  return doc
}
function elements(parent:Document|Element,name:string){
  return Array.from(parent.getElementsByTagNameNS('*',name))
}
function strings(e:Element){
  return elements(e,'t').filter(el=>el.parentElement?.localName!=='rPh').map(el=>el.textContent??'').join('')
}
function workbook(bytes:Uint8Array):Sheet[]{
  let total=0
  const files=unzipSync(bytes,{filter:entry=>{
    if(!/^xl\/(worksheets\/sheet\d+\.xml|sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels)$/i.test(entry.name))return false
    total+=entry.originalSize
    if(total>48*1024*1024 || entry.originalSize>30*1024*1024)throw Error('工作表太大，请拆成几个文件或改用 CSV')
    return true
  }})
  const part=(n:string)=>read(strFromU8(files[n]))
  const shared=files['xl/sharedStrings.xml']?elements(part('xl/sharedStrings.xml'),'si').map(strings):[]
  const targets:Record<string,string>=Object.create(null)
  if(files['xl/_rels/workbook.xml.rels'])for(const rel of elements(part('xl/_rels/workbook.xml.rels'),'Relationship')){
    targets[rel.getAttribute('Id')||'']=(rel.getAttribute('Target')||'').replace(/^\/?xl\//,'')
  }
  const ws=files['xl/workbook.xml']?elements(part('xl/workbook.xml'),'sheet'):[]
  const keys=Object.keys(files).filter(k=>/^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
  const available=ws.length?ws.flatMap((el,i)=>{
    const key=targets[el.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id')??el.getAttribute('r:id')??'']
    const path=key?'xl/'+key:keys[i]
    return path&&keys.includes(path)&&!['hidden','veryHidden'].includes(el.getAttribute('state')||'')?[{name:el.getAttribute('name')||'工作表 '+(i+1),path}]:[]
  }):keys.map((path,i)=>({name:'工作表 '+(i+1),path}))
  if(!available.length)throw Error('没有找到可读的工作表，请检查格式或加密设置')
  let count=0
  return available.map(({path,name})=>{
    const rows:string[][]=[]
    for(const row of elements(part(path),'row')){
      const rowNo=Number(row.getAttribute('r'))||rows.length+1
      let col=0
      const fields:string[]=[]
      for(const cell of elements(row,'c')){
        const letters=cell.getAttribute('r')?.match(/^[A-Z]+/)?.[0]
        if(letters)col=Array.from(letters).reduce((n,l)=>n*26+l.charCodeAt(0)-64,0)-1
        const type=cell.getAttribute('t')
        const text=elements(cell,'v')[0]?.textContent??''
        const value=type==='inlineStr'?strings(cell):type==='s'?shared[Number(text)]??'':type==='e'?'#错误':text
        if(value.trim()&&col<MAX_COLS)fields[col]=value
        col++
      }
      if(!fields.length)continue
      if(++count>MAX_ROWS||rowNo>MAX_ROWS||rowNo<1||!Number.isInteger(rowNo))throw Error('每次最多读取 30,000 行')
      rows[rowNo-1]=fields
    }
    return {name,rows}
  }).filter(sheet=>sheet.rows.length)
}
// Parse Excel clipboard TSV, RFC-4180 CSV, or common semicolon-separated tables.
export function delimited(raw:string,delimiter:string):string[][]{
  const rows:string[][]=[]
  let cell='',row:string[]=[],quoted=false
  const push=()=>{
    if(row.length>=MAX_COLS)throw Error('列数超过 200，请仅保留卡表列')
    row.push(cell);cell=''
  }
  for(let i=0;i<raw.length;i++){
    const c=raw[i]
    if(c==='"'){
      if(quoted&&raw[i+1]==='"'){cell+='"';i++}
      else if(quoted||cell==='')quoted=!quoted
      else cell+=c
    }else if(quoted)cell+=c
    else if(c===delimiter)push()
    else if(c==='\n'||c==='\r'){
      if(c==='\r'&&raw[i+1]==='\n')i++
      push();rows.push(row);row=[]
      if(rows.length>MAX_ROWS)throw Error('每次最多读取 30,000 行')
    }else cell+=c
  }
  if(quoted)throw Error('存在没有闭合的双引号，请检查表格的最后几行')
  if(cell||row.length){push();rows.push(row)}
  return rows
}
export function tableText(source:string,name='导入卡表'):Sheet[]{
  const raw=source.replace(/^\ufeff/,'').trimEnd()
  if(!raw.trim())throw Error('请先粘贴表头和卡牌数据')
  if(raw.length>FILE_LIMIT)throw Error('粘贴内容超过 16 MB，请分批导入')
  if(/^\s*[\[{]/.test(raw)){
    let obj
    try{obj=JSON.parse(raw)}catch{throw Error('JSON 格式错误，请检查引号、逗号或改用表格粘贴')}
    const items=Array.isArray(obj)?obj:obj?.cards
    if(!Array.isArray(items)||!items.length||items.length>MAX_ROWS)throw Error('需要 1 至 30,000 张卡牌的 JSON 数组')
    if(items.every(Array.isArray))return [{name,rows:items}]
    const header=new Set<string>()
    for(const item of items){
      if(!item||typeof item!=='object'||Array.isArray(item))throw Error('JSON 的每一行应为一个卡牌对象')
      for(const key of Object.keys(item))header.add(key)
      if(header.size>MAX_COLS)throw Error('列数超过 200，请仅保留卡表列')
    }
    const keys=[...header]
    return [{name,rows:[keys,...items.map(row=>keys.map(k=>Array.isArray(row[k])?row[k].join(' / '):row[k]))]}]
  }
  const lines=raw.split(/\r?\n/,25)
  const counts=(delim:string)=>lines.map(l=>l.split(delim).length-1).sort((a,b)=>b-a)
  const measure=(d:string)=>{
    const n=counts(d)
    return n.slice(0,12).reduce((a,b)=>a+Math.min(b,16),0)+(n[0]??0)
  }
  const sep=['\t',',',';','，'].sort((a,b)=>measure(b)-measure(a))[0]
  return [{name,rows:delimited(raw,sep)}]
}
export function decodeText(data:Uint8Array){
  if(data[0]===0xff&&data[1]===0xfe)return new TextDecoder('utf-16le').decode(data)
  if(data[0]===0xfe&&data[1]===0xff)return new TextDecoder('utf-16be').decode(data)
  try{return new TextDecoder('utf8',{fatal:true}).decode(data)}
  catch{return new TextDecoder('gb18030').decode(data)}
}
export async function readTable(file:File):Promise<Sheet[]>{
  if(file.size>FILE_LIMIT)return fail('文件超过 16 MB，请按作品拆分后导入')
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(bytes[0]===80&&bytes[1]===75){
    try{return workbook(bytes)}catch(e){
      if(e instanceof Error&&/[\u4E00-\u9FFF]/.test(e.message))throw e
      throw Error('无法解析此工作簿，请另存为 .xlsx 或 CSV 后再试')
    }
  }
  if((bytes[0]===208&&bytes[1]===207)||/\.xlsx?$/i.test(file.name))throw Error('此文件为旧版 Excel、已加密或已损坏，请另存为未加密的 .xlsx 或 CSV')
  return tableText(decodeText(bytes),file.name.replace(/\.[^.]+$/,''))
}
