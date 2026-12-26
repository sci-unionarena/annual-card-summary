import {build} from 'esbuild'
import {mkdirSync,readFileSync,writeFileSync,copyFileSync} from 'node:fs'
import {join} from 'node:path'
const dir='dist/analysis'
mkdirSync(dir,{recursive:true})
const license=['fflate','@xmldom/xmldom'].map(p=>p+'\n'+readFileSync('node_modules/'+p+'/LICENSE','utf8')).join('\n\n')
await build({bundle:true,entryPoints:['scripts/research.mjs'],platform:'node',target:'node20',format:'cjs',charset:'utf8',
  outfile:join(dir,'analyze.cjs'),legalComments:'inline',banner:{js:'/*\n'+license.replaceAll('*/','* /')+'\n*/'}})
await build({bundle:true,entryPoints:['scripts/library.mjs'],platform:'node',target:'node24',format:'cjs',charset:'utf8',
  outfile:join(dir,'library.cjs'),legalComments:'inline',banner:{js:'/*\n'+license.replaceAll('*/','* /')+'\n*/'}})
copyFileSync('public/data/template.xlsx',join(dir,'card-pool.xlsx'))
copyFileSync('ANALYSIS.md',join(dir,'说明.txt'))
const windows=[
  '@echo off','setlocal DisableDelayedExpansion','chcp 65001 >nul',
  'pushd "%~dp0" || exit /b 1','where node.exe >nul 2>nul',
  'if errorlevel 1 (','  echo 需要安装 Node.js 20 或更新版。','  pause','  exit /b 1',')',
  'if "%~1"=="" (','  node.exe "%~dp0analyze.cjs" "@ARK"',') else (','  node.exe "%~dp0analyze.cjs" "%~f1"',')',
  'set "studio_code=%errorlevel%"','popd','pause','exit /b %studio_code%','']
writeFileSync(join(dir,'分析卡表.cmd'),windows.join('\r\n'))
console.log('已打包到 '+dir)
