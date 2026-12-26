import { build, context } from 'esbuild'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
const dev=process.argv.includes('--watch')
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
  const data=markup.replace('<!--styles-->',()=>'<style>'+fc+css+'</style>').replace('<!--app-->',()=>suffix+'<script>'+js+'</script>')
    .replace('<!--licenses-->',()=>'<!--\n'+licenses.join('\n').replaceAll('--','—')+'\n-->')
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
