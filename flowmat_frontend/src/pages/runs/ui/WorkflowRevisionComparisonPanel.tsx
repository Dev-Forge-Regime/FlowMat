import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useWorkflowRevisionComparison, workflowRevisionComparisonPrefix, type WorkflowRevisionChange } from '../../../entities/workflow/api/useWorkflowRevisionComparison'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import type { WorkflowRevisionDto } from '../../../shared/types/api'
import { nameOf, t } from '../../../shared/i18n/t'

interface Props {
  userId: string
  projectId: string
  workflowId: string
  revisions: WorkflowRevisionDto[]
  available?: boolean
}

/** Only the current readable workflow can mount a comparison; changing identity discards local selections. */
export function WorkflowRevisionComparisonPanel(props: Props) {
  if (props.available === false || !props.userId || !props.projectId || !props.workflowId || props.revisions.length < 2) return null
  return <Comparison key={JSON.stringify([props.userId, props.projectId, props.workflowId])} {...props} />
}

const wrapped = { minWidth: 0, maxWidth: '100%', overflowWrap: 'anywhere' } as const

function Comparison({ userId, projectId, workflowId, revisions }: Props) {
  const sorted = [...revisions].sort((a, b) => b.revisionNo - a.revisionNo)
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(() => sorted[1].workflowRevisionId)
  const [to, setTo] = useState(() => sorted[0].workflowRevisionId)
  const [offsets, setOffsets] = useState([0])
  const [accessDenied, setAccessDenied] = useState(false)
  const valid = revisions.some((value) => value.workflowRevisionId === from)
    && revisions.some((value) => value.workflowRevisionId === to)

  return <section aria-label={t('Workflow revision comparison')} className="ui-review-box ui-long-text">
    <h2 className="ui-flush">{t('Workflow revision comparison')}</h2>
    <p className="ui-flush">{t('Compare saved workflow revisions, including HTTP bindings and mappings. This view does not change or execute them.')}</p>
    <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      {open ? t('Close comparison') : t('Compare revisions')}
    </button>
    {open && <>
      <div className="ui-toolbar-end ui-toolbar-end--spaced ui-field--shrink">
        {([['From revision', from, setFrom], ['To revision', to, setTo]] as const).map(([label, value, update]) =>
          <label key={label} className="ui-field ui-bounded">{t(label)}
            <select value={value} data-width="bounded" onChange={(event) => {
              update(event.target.value)
              setOffsets([0])
            }}>
              {!revisions.some((item) => item.workflowRevisionId === value) && <option value={value}>{t('Unavailable revision')}</option>}
              {sorted.map((item) => <option key={item.workflowRevisionId} value={item.workflowRevisionId}>v{item.revisionNo} · {nameOf('revisionStatus', item.status)}</option>)}
            </select>
          </label>)}
        <button type="button" onClick={() => { setFrom(to); setTo(from); setOffsets([0]) }}>{t('Swap revisions')}</button>
      </div>
      {!valid && <p role="alert">{t('A selected revision is no longer available. Choose revisions again.')}</p>}
      <ComparisonResults userId={userId} projectId={projectId} workflowId={workflowId} from={from} to={to}
        valid={valid} offsets={offsets} setOffsets={setOffsets} accessDenied={accessDenied} setAccessDenied={setAccessDenied} />
    </>}
  </section>
}

function ComparisonResults({ userId, projectId, workflowId, from, to, valid, offsets, setOffsets, accessDenied, setAccessDenied }: {
  userId: string; projectId: string; workflowId: string; from: string; to: string; valid: boolean;
  offsets: number[]; setOffsets: Dispatch<SetStateAction<number[]>>;
  accessDenied: boolean; setAccessDenied: Dispatch<SetStateAction<boolean>>
}) {
  const client = useQueryClient()
  const [refreshing, setRefreshing] = useState(false)
  const offset = offsets[offsets.length - 1]
  const query = useWorkflowRevisionComparison(userId, projectId, workflowId, from, to, offset, valid && !accessDenied)
  const refusal = [401, 403, 404].includes(errorStatus(query.error) ?? 0)
  const busy = query.isFetching || refreshing
  const current = valid && !accessDenied && !refusal && !query.isError && !busy ? query.data : undefined

  useEffect(() => {
    if (refusal) setAccessDenied(true)
  }, [refusal, setAccessDenied])

  async function refresh() {
    if (busy || !valid) return
    setRefreshing(true)
    try {
      const queryKey = [...workflowRevisionComparisonPrefix, userId, projectId, workflowId]
      await client.cancelQueries({ queryKey })
      await client.invalidateQueries({ queryKey, refetchType: 'none' })
      const result = await query.refetch()
      if (result.isSuccess) setAccessDenied(false)
    } finally {
      setRefreshing(false)
    }
  }

  return <>
    <button type="button" disabled={busy || !valid} onClick={() => { void refresh() }}>{t('Refresh comparison')}</button>
    {busy && <p role="status">{t('Loading revision comparison...')}</p>}
    {accessDenied && !query.isError && <p role="alert">{t('The revision comparison is unavailable. Refresh comparison to check access again.')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load the revision comparison.'))}</p>}
    {current && <>
      <p role="status">{t('{count} changes', { count: current.totalChanges })}</p>
      {current.totalChanges === 0 && <p>{t('No differences between these revisions.')}</p>}
      <div aria-label={t('Revision changes')} className="ui-stack--12 ui-field--shrink">
        {current.changes.map((item, index) => <Change key={`${offset + index}:${item.section}:${item.entityId}:${item.path}`} item={item} />)}
      </div>
    </>}
    <div className="ui-wrap-row ui-field--shrink">
      <button type="button" disabled={busy || accessDenied || offsets.length === 1} onClick={() => setOffsets((values) => values.slice(0, -1))}>{t('Previous changes')}</button>
      <span>{t('Page {page}', { page: offsets.length })}</span>
      <button type="button" disabled={busy || !current || current.nextOffset === null} onClick={() => {
        const next = current?.nextOffset
        if (next != null) setOffsets((values) => [...values, next])
      }}>{t('Next changes')}</button>
    </div>
  </>
}

function Change({ item }: { item: WorkflowRevisionChange }) {
  const exact = (item.kind === 'added' || typeof item.beforeJson === 'string')
    && (item.kind === 'removed' || typeof item.afterJson === 'string')
  return <article aria-label={`${nameOf('changeKind', item.kind)} ${nameOf('changeSection', item.section)} ${item.entityId ?? ''} ${item.path}`} className="ui-change ui-long-text ui-bounded">
    <h3 className="ui-flush ui-long-text ui-bounded">{nameOf('changeKind', item.kind)} · {nameOf('changeSection', item.section)}{item.entityId === null ? '' : ` · ${item.entityId}`}</h3>
    <code style={wrapped}>{item.path || t('(whole value)')}</code>
    {!exact && <p role="alert">{t('Exact JSON is unavailable for this change.')}</p>}
    {exact && <div className="ui-change__sides">
      {([['Before', item.kind === 'added' ? t('Absent') : item.beforeJson], ['After', item.kind === 'removed' ? t('Absent') : item.afterJson]] as const)
        .map(([label, json]) => <div key={label} style={wrapped}>
          <h4 className="ui-mb4">{t(label)}</h4>
          <pre aria-label={t(label)} className="ui-flush ui-preserve ui-long-text ui-bounded">{json}</pre>
        </div>)}
    </div>}
  </article>
}
