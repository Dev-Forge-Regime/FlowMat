import { useState } from 'react'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useProjectEditionQuery, useSaveProjectEdition, type EditionChoice } from '../../../entities/project/api/useProjectEdition'
import { useProjectMembersQuery } from '../../../entities/project/api/useProjectMembersQuery'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'

/**
 * The modules this project turns on (docs/architecture/adr/ADR-059-editions.md): menus and the server follow them. Turning one off
 * keeps its data; turning it on again shows it.
 */
export function ProjectEditionPanel({ projectId }: { projectId: string }) {
  const query = useProjectEditionQuery(projectId)
  const save = useSaveProjectEdition(projectId)
  const { data: members = [] } = useProjectMembersQuery(projectId)
  const { data: user } = useCurrentUserQuery()
  const owner = members.some((m) => m.userId === user?.userId && m.projectRole === 'owner')
  const [draft, setDraft] = useState<EditionChoice | null>(null)
  const shown = draft ?? (query.data ? { erp: query.data.erp, mes: query.data.mes, flow: query.data.flow } : null)
  const problem = shown && !shown.erp && !shown.mes && !shown.flow ? t('Turn on at least one module.')
    : shown && shown.mes && !shown.flow ? t('MES runs on process flows; turn process flows on with it.') : null
  const modules: { key: keyof EditionChoice; label: string; hint: string }[] = [
    { key: 'erp', label: t('ERP'), hint: t('Partners, sales, invoices, purchasing and what is owed') },
    { key: 'mes', label: t('MES'), hint: t('Work orders, production runs, workers and equipment') },
    { key: 'flow', label: t('Process flows'), hint: t('The flow editor, runs, templates and rules') },
  ]
  return <section aria-label={t('Edition')} style={{ border: '1px solid var(--border)', borderRadius: 16, padding: 24, minWidth: 0 }}>
    <h2>{t('Edition')}</h2>
    <p>{t('Choose what this project uses. Menus follow it, and the server refuses the rest. Items, stock and BOMs are always on.')}</p>
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {shown && <div style={{ display: 'grid', gap: 6 }}>
      {modules.map((one) => <label key={one.key} style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
        <input type="checkbox" checked={shown[one.key]} disabled={!owner || save.isPending}
          onChange={(event) => setDraft({ ...shown, [one.key]: event.target.checked })} />
        <span><strong>{one.label}</strong> · {one.hint}</span>
      </label>)}
      {problem && <p role="alert">{problem}</p>}
      {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
      {save.isSuccess && !draft && <p role="status">{t('Saved.')}</p>}
      {owner ? <button type="button" disabled={save.isPending || !draft || Boolean(problem)} onClick={() => {
        if (!draft || !query.data) return
        save.mutate({ choice: draft, expectedVersion: query.data.version }, { onSuccess: () => setDraft(null) })
      }}>{t('Save edition')}</button> : <p>{t('Only the project owner can change the edition.')}</p>}
    </div>}
  </section>
}
