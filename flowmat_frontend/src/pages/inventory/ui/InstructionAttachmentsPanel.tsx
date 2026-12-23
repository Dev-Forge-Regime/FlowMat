import { useState } from 'react'
import { useInstructionAttachments } from '../../../entities/production/api/useInstructionAttachments'
import { downloadInstructionAttachment, type AttachmentUpload, type InstructionAttachment } from '../../../entities/production/api/instructionAttachments'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useProjectMembersQuery } from '../../../entities/project/api/useProjectMembersQuery'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { t } from '../../../shared/i18n/t'
export function InstructionAttachmentsPanel({projectId,instructionId,editable=false}:{projectId:string;instructionId:string;editable?:boolean}) {
 const {query,upload,remove}=useInstructionAttachments(instructionId)
 const {data:user}=useCurrentUserQuery(),{data:members=[]}=useProjectMembersQuery(projectId)
 const canWrite=editable && members.some(m=>m.userId===user?.userId && m.memberStatus==='active' && (m.projectRole==='owner'||m.projectRole==='editor'))
 const [selected,setSelected]=useState<AttachmentUpload|null>(null)
 const [unconfirmed,setUnconfirmed]=useState(false)
 const [message,setMessage]=useState<string|null>(null)
 const [downloading,setDownloading]=useState<string|null>(null)
 const locked=upload.isPending||remove.isPending||unconfirmed
 async function save() {
  if(!selected||!canWrite) return
  setMessage(null)
  try {await upload.mutateAsync(selected);setSelected(null);setUnconfirmed(false)}
  catch(error) {
   const status=errorStatus(error)
   if(status===null||status>=500) {setUnconfirmed(true);setMessage('Upload is unconfirmed. Retry with the same file to recover the result.')}
   else {setUnconfirmed(false);setMessage(errorMessage(error,'File could not be uploaded.'))}
  }
 }
 async function download(row:InstructionAttachment) {
  setDownloading(row.attachmentId);setMessage(null)
  try {
   const blob=await downloadInstructionAttachment(row),url=URL.createObjectURL(blob)
   const link=document.createElement('a');link.href=url;link.download=row.fileName;document.body.append(link);link.click();link.remove()
   window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  } catch(error) {setMessage(errorMessage(error,'File could not be downloaded.'))}
  finally {setDownloading(null)}
 }
 return <section aria-label={t('Instruction attachments')} className="ui-detail ui-field--shrink">
  <h4>{t('Attachments')}</h4>
  {query.isLoading&&<p>{t('Loading attachments…')}</p>}
  {query.isError&&<div role="alert">{errorMessage(query.error,'Attachments could not be loaded.')} <button type="button" onClick={()=>void query.refetch()}>{t('Retry attachment list')}</button></div>}
  {query.isSuccess&&query.data.length===0&&<p>{t('No attachments.')}</p>}
  {(query.data??[]).map(row=><div key={row.attachmentId} className="ui-wrap-row ui-mb2">
   <span className="ui-long-text">{row.fileName} · {Math.ceil(row.sizeBytes/1024)} KB</span>
   <button type="button" aria-label={t('Download {fileName}', { fileName: row.fileName })} disabled={downloading!==null} onClick={()=>void download(row)}>{t('Download')}</button>
   {canWrite&&<button type="button" aria-label={t('Remove {fileName}', { fileName: row.fileName })} disabled={locked} onClick={()=>remove.mutate(row.attachmentId)}>{t('Remove')}</button>}
  </div>)}
  {canWrite&&<div className="ui-grid">
   <label>{t('Attachment file')} <input key={selected?.attachmentId??'empty'} type="file" disabled={locked} accept=".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt,.csv" onChange={event=>{
    const file=event.target.files?.[0];setSelected(file?{attachmentId:crypto.randomUUID(),file}:null);setMessage(null);upload.reset()
   }}/></label>
   {selected&&<span className="ui-long-text">{selected.file.name}</span>}
   <button type="button" disabled={!selected||upload.isPending||remove.isPending} onClick={()=>void save()}>{unconfirmed?t('Retry upload'):t('Upload attachment')}</button>
  </div>}
  {message&&<p role="alert">{message}</p>}
  {remove.error&&<p role="alert">{errorMessage(remove.error,'Attachment removal could not be confirmed. Retry removal.')}</p>}
 </section>
}
