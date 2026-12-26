import {useRef,useState} from 'react'
import {Archive as ArchiveIcon,ArrowDownToLine,ArrowUpFromLine,AlertCircle,Check,HardDrive} from 'lucide-react'
import {db,KEY,useApp} from './state.tsx'
import {ModalBox} from './ui.tsx'
import {download} from './io.ts'
import {ARCHIVE_LIMIT,commitMerge,planMerge,readBackup,snapshot,type Archive,type Merge} from './backup.ts'
import './backup.css'

type Preview={original:Archive;plan:Merge;filename:string;created:number}
const issue=(e:unknown)=>e instanceof Error&&!(e instanceof SyntaxError||e instanceof TypeError||e instanceof DOMException)?
  e.message:'备份结构不完整或本地存储暂不可用，请选择本工具导出的原始文件并检查浏览器权限。'
export function Backup(){
  const {store,storageError,poolError}=useApp()
  const input=useRef<HTMLInputElement>(null)
  const [busy,wait]=useState(false)
  const [preview,review]=useState<Preview|null>(null)
  const [error,warn]=useState('')
  const [status,show]=useState('')
  const clear=()=>{if(!busy){review(null);warn('');show('')}}
  async function save(){
    clear()
    wait(true)
    try{
      const archive=await snapshot(store)
      const text=JSON.stringify(archive)
      const blob=new Blob([text],{type:'application/json;charset=utf-8'})
      download('携战之境-完整备份-'+new Date(archive.created).toISOString().replace(/[-:]/g,'').slice(0,15)+'.json',blob)
      if(blob.size>ARCHIVE_LIMIT)warn('已导出原始数据，文件超过当前版本的 64 MB 合并上限。')
      else show('已生成备份，包含 '+archive.pools.length+' 个自定义卡池、'+store.saved.length+' 套卡组和 '+archive.matches.length+' 局对战。请妥善保管文件。')
    }catch(e){warn(issue(e))}
    finally{wait(false)}
  }
  async function openFile(file:File){
    clear();wait(true)
    try{
      if(storageError||poolError)throw Error('本机存储暂不可用。请先导出当前数据，并检查浏览器设置后再合并。')
      if(file.size>ARCHIVE_LIMIT)throw Error('备份文件超过 64 MB，无法直接合并。')
      const foreign=readBackup(await file.text(),db)
      const original=await snapshot(store)
      review({original,plan:planMerge(original,foreign),filename:file.name,created:foreign.created})
    }catch(e){warn(issue(e))}
    finally{wait(false)}
  }
  async function merge(){
    if(!preview||busy)return
    wait(true)
    try{
      await commitMerge(KEY,preview.original,preview.plan)
      location.reload()
    }catch(e){warn(issue(e));wait(false)}
  }
  const warning=error?<div className="backup-issue" role="alert"><AlertCircle size={17}/>{error}</div>:null
  return <section className="backup-panel" aria-label="本地备份与迁移">
    <div className="backup-info">
      <span><HardDrive size={22}/></span>
      <div><h2>本地备份与迁移</h2>
        <p>在手机和电脑间迁移卡池、卡组、草稿、收藏、对局和指导记录。JSON 文件只在本机读写。</p>
      </div>
    </div>
    <div className="backup-controls">
      <button className="btn subtle" onClick={save} disabled={busy}><ArrowDownToLine size={16}/>导出完整备份</button>
      <button className="btn subtle" disabled={busy} onClick={()=>input.current?.click()}><ArrowUpFromLine size={16}/>导入备份</button>
      <input type="file" accept=".json,application/json" hidden ref={input} aria-label="选择完整备份文件"
        onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void openFile(file)}}/>
    </div>
    {!preview&&warning}
    {!preview&&(busy||status)&&<p className="backup-status" role="status">{busy?'正在处理备份…':status}</p>}
    {preview&&<ModalBox title="合并备份" className="backup-popup" back={clear} footer={<>
      <button className="btn subtle" onClick={clear} disabled={busy}>{preview.plan.extra?'取消':'关闭'}</button>
      {!!preview.plan.extra&&<button className="btn primary" disabled={busy||!!error} onClick={merge}><Check size={16}/>{busy?'正在合并…':'确认合并并刷新'}</button>}
    </>}>
      <div className="backup-source"><ArchiveIcon size={19}/><div>{preview.filename}<small>导出于 {new Date(preview.created).toLocaleString('zh-CN')}</small></div></div>
      <table aria-label="数据合并预览"><thead><tr><th>数据类型</th><th>文件内</th><th>将新增</th></tr></thead>
        <tbody>{preview.plan.counts.map(([label,total,added])=><tr key={label}><td>{label}</td><td>{total}</td><td>{added?'+'+added:'—'}</td></tr>)}</tbody>
      </table>
      {preview.plan.liveConflict&&<p>本机已有该对局或其他未完对局，本次将跳过备份中的未完对局。</p>}
      {!!preview.plan.converted&&<p>有 {preview.plan.converted} 份草稿与正在编辑的作品重合，将作为独立存档保留。</p>}
      <p>{preview.plan.extra?'本机已有的存档会保留，重复记录将跳过。请先结束其他窗口中的编辑和批量对局。合并成功后，页面将自动刷新。':'没有可新增的数据，本机记录保持不变。'}</p>
      {warning}
    </ModalBox>}
  </section>
}
