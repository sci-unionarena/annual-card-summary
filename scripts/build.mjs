import { build, context } from 'esbuild'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import {createHash} from 'node:crypto'
import {dirname} from 'node:path'
import { join } from 'node:path'
const dev=process.argv.includes('--watch')
const studio=process.argv.includes('--studio')
let embedded=''
if(studio){
  const file=process.env.UA_CARD_TEXT
  if(!file)throw Error('请将 UA_CARD_TEXT 指向完整的 card-text.jsonl')
  const bytes=await readFile(file)
  const verification=JSON.parse(await readFile(join(dirname(file),'audit.json'),'utf8'))
  if(verification.missing.length||createHash('sha256').update(bytes).digest('hex')!==verification.sha256)
    throw Error('卡文批次校验失败')
  const data=bytes.toString('utf8').trimEnd().split('\n').map(line=>{
    const x=JSON.parse(line)
    // Preserve offsets and same-number flags only where a deck lookup can use them.
    if(x.body?.actions.includes('查看牌库顶')&&x.body.actions.includes('加入手牌'))
      x.references=x.references.filter(r=>r.section==='effect')
    else delete x.references
    delete x.index.prints
    delete x.index.keywords
    if(x.raid)delete x.raid.groups
    return x
  })
  embedded=gzipSync(JSON.stringify(data),{level:9}).toString('base64')
}
await mkdir('dist',{recursive:true})
const suffix=`<noscript>请打开浏览器的 JavaScript 来使用组牌工坊。</noscript>`
const fonts=[['inter',400],['inter',500],['inter',600],['inter',700],['barlow-condensed',600],['barlow-condensed',700]]
const fc=(await Promise.all(fonts.map(async ([face,w])=>{
  const path=join('node_modules','@fontsource',face,'files',`${face}-latin-${w}-normal.woff2`)
  return `@font-face{font-family:${face==='inter'?'Inter':'Barlow'};font-display:swap;font-style:normal;font-weight:${w};src:url(data:font/woff2;base64,${(await readFile(path)).toString('base64')})format('woff2');unicode-range:U+0000-00FF}`
}))).join('')
const licenses=await Promise.all(['@fontsource/inter','@fontsource/barlow-condensed','react','react-dom','scheduler','fflate','lucide-react'].map(async f=>f+'\n'+await readFile('node_modules/'+f+'/LICENSE','utf8')))
const markup=await readFile('src/index.html','utf8')
async function assemble(result){
  if(result.errors.length)return
  const js=result.outputFiles.find(f=>f.path.endsWith('.js')).text.replace(/<\/script/gi,'<\\/script')
  const css=result.outputFiles.find(f=>f.path.endsWith('.css')).text
  // Use replacement functions: '$&' in the app is data, not a substitution.
  const payload=embedded?'<script type="application/octet-stream" id="localText">'+embedded+'</script>':''
  const data=markup.replace('<!--styles-->',()=>'<style>'+fc+css+'</style>').replace('<!--app-->',()=>suffix+payload+'<script>'+js+'</script>')
    .replace('<!--licenses-->',()=>'<!--\n'+licenses.join('\n').replaceAll('--','—')+'\n-->')
  if(studio){
    await writeFile('dist/arena.html',data.replace('<html lang="zh-CN"','<html data-start="arena" lang="zh-CN"'))
    await writeFile('dist/lab.html',data.replace('<html lang="zh-CN"','<html data-start="lab" lang="zh-CN"'))
    console.log('Built offline practice and deck editor',Buffer.byteLength(data),'bytes')
    return
  }
  await writeFile('dist/.index.tmp',data)
  await rename('dist/.index.tmp','dist/index.html')
  const zipped=gzipSync(data,{level:8})
  await writeFile('dist/.bundle.tmp',zipped)
  await rename('dist/.bundle.tmp','dist/index.html.gz')
  console.log('Built self-contained page, '+zipped.byteLength+' bytes over gzip.')
}
const config={entryPoints:['src/App.tsx'],outfile:'dist/app.js',bundle:true,write:false,
  minify:true,charset:'utf8',target:['safari15','chrome100','firefox100'],platform:'browser',
  loader:{'.webp':'dataurl','.xlsx':'dataurl'},jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'page',setup(b){b.onEnd(assemble)}}]}
if(dev){const c=await context(config);await c.watch();console.log('Watching source. Run npm start to serve.')}
else await build(config)
