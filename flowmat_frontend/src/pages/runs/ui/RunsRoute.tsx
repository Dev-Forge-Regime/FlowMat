import { showForm } from '../../../shared/ui/stackedForm'
import { dateLocale } from '../../../shared/lib/dateLocale'
import { useMemo, useState, type FormEvent, useRef } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useWorkflowsQuery } from '../../../entities/workflow/api/useWorkflowsQuery'
import { usePublishWorkflowRevisionMutation, useWorkflowRevisionsQuery } from '../../../entities/workflow/api/useWorkflowRevisions'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useProductionRunPages } from '../../../entities/production/api/useProductionRunsQuery'
import { useStartProductionRunMutation } from '../../../entities/production/api/useStartProductionRunMutation'
import { StartReadiness } from './StartReadiness'
import { RevisionList } from './RevisionList'
import { useProjectOpenWorkOrdersQuery, useWorkOrderTotalsQuery } from '../../../entities/production/api/useWorkOrders'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { runnableWorkOrders } from '../model/workOrderActions'
import { useBomsQuery } from '../../../entities/bom/api/useBoms'
import { approvedRevision, zoneDay } from '../../inventory/model/bomModel'
import { useProjectTimeZone } from '../../../entities/project/api/useProjectTimeZone'
import { formatQty } from './runDisplay'
import { StatusBadge } from '../../../shared/ui/StatusBadge'
import { WorkOrdersPanel } from './WorkOrdersPanel'
import { FlowRunsPanel } from './FlowRunsPanel'
import { HttpExecutionAttentionPanel } from './HttpExecutionAttentionPanel'
import { WorkflowRevisionComparisonPanel } from './WorkflowRevisionComparisonPanel'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { nameOf, t } from '../../../shared/i18n/t'
import './runs.css'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { EmptyState, LoadingState } from '../../../shared/ui/States'

const RUN_TYPES = ['actual', 'simulation']


export function RunsRoute() {
  // Stacked, the form that starts a run is below the runs (shared/ui/stackedForm.ts).
  const startRef = useRef<HTMLElement>(null)
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()

  const me = useCurrentUserQuery()
  const userId = !me.isError ? me.data?.userId ?? '' : ''
  const workflowsQuery = useWorkflowsQuery(projectId)
  const itemsQuery = useItemsQuery(projectId)
  const workflows = !workflowsQuery.isError ? workflowsQuery.data ?? [] : []
  const workflowId = searchParams.get('workflowId') ?? workflows[0]?.workflowId ?? ''
  const requestedView = searchParams.get('view')
  const view = requestedView === 'work-orders' || requestedView === 'flow-runs' ? requestedView : 'runs'

  const search = useSearchText()
  const runsQuery = useProductionRunPages(workflowId, search.text)
  const startMutation = useStartProductionRunMutation(workflowId)
  const revisionsQuery = useWorkflowRevisionsQuery(workflowId)
  const publishRevision = usePublishWorkflowRevisionMutation(workflowId)
  const revisions = revisionsQuery.data ?? []
  const publishedRevisions = revisions.filter((revision) => revision.status === 'published')
  const revisionNumberById = new Map(revisions.map((revision) => [revision.workflowRevisionId, revision.revisionNo]))
  const openOrders = useProjectOpenWorkOrdersQuery(projectId)
  const workOrders = openOrders.data ?? []
  const orderCount = useWorkOrderTotalsQuery(projectId).data?.total ?? '—'
  const selectableOrders = runnableWorkOrders(workOrders, workflowId)

  const [form, setForm] = useState({ workOrderId: '', targetItemId: '', plannedOutputQty: '', runType: 'actual', useBom: true, workflowRevisionId: '' })
  const selectedRevisionId = publishedRevisions.some((revision) => revision.workflowRevisionId === form.workflowRevisionId)
    ? form.workflowRevisionId
    : publishedRevisions[0]?.workflowRevisionId ?? ''
  const boms = useBomsQuery(projectId).data ?? []
  // An order with a BOM always plans from it (the server uses the order's BOM), so the checkbox only applies without one.
  const orderBomId = workOrders.find((order) => order.workOrderId === form.workOrderId)?.bomId ?? null
  const orderBom = orderBomId ? boms.find((candidate) => candidate.bomId === orderBomId) : undefined
  // A run without an order plans from the revision effective on the project's today, as the server does.
  const timeZone = useProjectTimeZone(projectId ?? '').query.data?.timeZone
  const bom = !orderBomId && form.targetItemId ? approvedRevision(boms, form.targetItemId, zoneDay(timeZone)) : undefined

  function setView(next: 'runs' | 'work-orders' | 'flow-runs') {
    const params: Record<string, string> = {}
    if (searchParams.get('workflowId')) params.workflowId = searchParams.get('workflowId') as string
    if (next !== 'runs') params.view = next
    setSearchParams(params, { replace: true })
  }

  /** Choosing an order pre-fills its target item and the quantity still to produce. */
  function selectWorkOrder(workOrderId: string) {
    const order = workOrders.find((candidate) => candidate.workOrderId === workOrderId)
    const remaining = order?.targetQuantity ? Math.max(0, order.targetQuantity - Number(order.producedQuantity)) : null
    setForm((f) => ({
      ...f,
      workOrderId,
      targetItemId: order?.targetItemId ?? f.targetItemId,
      plannedOutputQty: remaining !== null ? String(remaining) : f.plannedOutputQty,
    }))
  }

  const itemLabel = useMemo(
    () => new Map((itemsQuery.data ?? []).map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`])),
    [itemsQuery.data],
  )
  const runs = runsQuery.data?.pages.flatMap((page) => page.items) ?? []

  function selectWorkflow(nextWorkflowId: string) {
    setSearchParams(view === 'runs' ? { workflowId: nextWorkflowId }
      : { workflowId: nextWorkflowId, view }, { replace: true })
    setForm((f) => ({ ...f, workOrderId: '', workflowRevisionId: '' }))
    search.clear()
    startMutation.reset()
    publishRevision.reset()
  }

  async function handlePublish() {
    try {
      const revision = await publishRevision.mutateAsync()
      setForm((current) => ({ ...current, workflowRevisionId: revision.workflowRevisionId }))
    } catch {
      // The mutation error is shown next to the publish control.
    }
  }

  async function handleStart(e: FormEvent) {
    e.preventDefault()
    try {
      const run = await startMutation.mutateAsync({
        projectId,
        workflowId,
        workflowRevisionId: selectedRevisionId,
        targetItemId: form.targetItemId || undefined,
        plannedOutputQty: Number(form.plannedOutputQty),
        runType: form.runType,
        workOrderId: form.workOrderId || undefined,
        bomId: form.useBom && bom ? bom.bomId : undefined,
      })
      navigate(`/projects/${projectId}/runs/${run.productionRunId}`)
    } catch {
      // Surfaced through the mutation error state below the form (includes rule-engine rejections).
    }
  }

  return (
    <div className="app-page">
      <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
      <h1>{t('Production')}</h1>

      <div role="tablist" className="ui-tabs">
        {(['runs', 'flow-runs', 'work-orders'] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={view === name}
            onClick={() => setView(name)}
            className="run-tab"
          >
            {name === 'runs' ? t('Runs') : name === 'flow-runs' ? t('Flow executions') : t('Work Orders ({count})', { count: orderCount })}
          </button>
        ))}
      </div>

      {view !== 'work-orders' && userId && !workflowsQuery.isError
        && workflows.some((workflow) => workflow.workflowId === workflowId)
        && revisionsQuery.isSuccess && !revisionsQuery.isError && (
          <WorkflowRevisionComparisonPanel key={`${userId}:${projectId}:${workflowId}`}
            userId={userId} projectId={projectId} workflowId={workflowId} revisions={revisions} />
        )}

      {view === 'work-orders' && (
        <WorkOrdersPanel projectId={projectId} workflows={workflows} items={itemsQuery.data ?? []} />
      )}

      {view === 'flow-runs' && (
        <>
          <HttpExecutionAttentionPanel key={projectId} projectId={projectId} />
          {!workflowsQuery.isPending && !workflowsQuery.isError && searchParams.has('workflowId')
            && !workflows.some((workflow) => workflow.workflowId === workflowId)
            ? <p role="alert">{t('Requested workflow is unavailable.')}</p>
            : <FlowRunsPanel key={`${projectId}:${workflowId}`} projectId={projectId} workflowId={workflowId}
              workflows={workflows} revisions={revisions} onSelectWorkflow={selectWorkflow} />}
        </>
      )}

      {view === 'runs' && workflowsQuery.isLoading && <p>{t('Loading workflows...')}</p>}
      {workflowsQuery.isError && (
        <p className="ui-danger">{errorMessage(workflowsQuery.error, t('Failed to load workflows.'))}</p>
      )}
      {view === 'runs' && !workflowsQuery.isLoading && workflows.length === 0 && (
        <p className="inspector-hint">{t('This project has no workflows yet. Create one from the home screen to start runs.')}</p>
      )}

      {view === 'runs' && workflows.length > 0 && (
        <>
          <label className="ui-filter--roomy">
            <span>{t('Workflow')}</span>
            <select value={workflowId} onChange={(e) => selectWorkflow(e.target.value)}>
              {workflows.map((wf) => <option key={wf.workflowId} value={wf.workflowId}>{wf.workflowName}</option>)}
            </select>
            <Link to={`/projects/${projectId}/workflows/${workflowId}`} className="ui-accent">
              {t('Open canvas')}
            </Link>
          </label>

          <div className="ui-split ui-split--side-320" data-list-form="900">
            <section className="ui-scroll-x">
              <button type="button" data-stacked-only onClick={() => showForm(startRef.current)}>{t('Start Run')}</button>
              {!(runsQuery.isSuccess && runs.length === 0 && !search.text && !search.input) && <div className="ui-mb2">
                <SearchBox label={t('Search runs')} placeholder={t('run or work order number')} search={search} />
              </div>}
              {runsQuery.isLoading && <LoadingState message={t('Loading runs...')} />}
              {runsQuery.isError && (
                <p className="ui-danger">{errorMessage(runsQuery.error, t('Failed to load runs.'))}</p>
              )}
              {runsQuery.isSuccess && runs.length === 0 && (
                <EmptyState message={search.text ? t('No runs match.') : t('No runs for this workflow yet. Start one with the form.')} />
              )}
              {runs.length > 0 && (
                <table aria-label={t('Run list')} data-width="full" data-density="cozy" data-gap="below">
                  <thead>
                    <tr className="ui-thead-row">
                      <th className="ui-nowrap-text">{t('Run')}</th>
                      <th className="ui-nowrap-text">{t('Workflow revision')}</th>
                      <th className="ui-nowrap-text">{t('Status')}</th>
                      <th className="ui-nowrap-text">{t('Type')}</th>
                      <th className="ui-nowrap-text">{t('Target item')}</th>
                      <th className="ui-right ui-nowrap-text">{t('Planned')}</th>
                      <th className="ui-right ui-nowrap-text">{t('Actual')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {runs.map((run) => (
                      <tr key={run.productionRunId} className="ui-row">
                        <td className="ui-nowrap-text">
                          <Link
                            to={`/projects/${projectId}/runs/${run.productionRunId}`}
                            className="ui-accent"
                          >
                            <code>{run.runNumber}</code>
                          </Link>
                          {run.workOrderId && (
                            <div className="ui-meta--tiny">
                              {run.workOrderNumber ?? run.workOrderId}
                            </div>
                          )}
                        </td>
                        <td>
                          {run.workflowRevisionId
                            ? `v${revisionNumberById.get(run.workflowRevisionId) ?? '?'}`
                            : t('Legacy draft')}
                        </td>
                        <td><StatusBadge kind="run" status={run.runStatus.toLowerCase()} /></td>
                        <td className="ui-dim">{run.runType ? nameOf('runType', run.runType) : '-'}</td>
                        <td className="ui-dim">
                          {run.targetItemId ? itemLabel.get(run.targetItemId) ?? run.targetItemId : '-'}
                        </td>
                        <td className="ui-right">{formatQty(run.plannedOutputQty)}</td>
                        <td className="ui-right">{formatQty(run.actualOutputQty)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <MoreRows query={runsQuery} shown={runs.length} />
            </section>

            <section ref={startRef} className="ui-panel">
              <h3 className="ui-mt0">{t('Start Run')}</h3>
              <form onSubmit={(e) => void handleStart(e)} className="ui-stack">
                <label className="ui-field">
                  <span>{t('Workflow revision *')}</span>
                  <select
                    value={selectedRevisionId}
                    onChange={(e) => setForm((current) => ({ ...current, workflowRevisionId: e.target.value }))}
                    disabled={publishedRevisions.length === 0}
                  >
                    {publishedRevisions.length === 0 && <option value="">{t('No published revision')}</option>}
                    {publishedRevisions.map((revision) => (
                      <option key={revision.workflowRevisionId} value={revision.workflowRevisionId}>
                        v{revision.revisionNo} · {new Date(revision.publishedAt).toLocaleString(dateLocale())}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" onClick={() => void handlePublish()} disabled={!workflowId || publishRevision.isPending}>
                  {publishRevision.isPending ? t('Publishing...') : t('Publish current workflow')}
                </button>
                <RevisionList workflowId={workflowId} revisions={revisions} />
                {revisionsQuery.isError && (
                  <p className="ui-danger ui-caption ui-flush">
                    {errorMessage(revisionsQuery.error, t('Failed to load workflow revisions.'))}
                  </p>
                )}
                {publishRevision.isError && (
                  <p className="ui-danger ui-caption ui-flush">
                    {errorMessage(publishRevision.error, t('Failed to publish workflow.'))}
                  </p>
                )}
                {!revisionsQuery.isLoading && publishedRevisions.length === 0 && (
                  <p className="inspector-hint ui-caption ui-flush">
                    {t('Publish this workflow before starting a versioned run.')}
                  </p>
                )}
                <label className="ui-field">
                  <span>{t('Work order')}</span>
                  <select value={form.workOrderId} onChange={(e) => selectWorkOrder(e.target.value)}>
                    <option value="">{t('None')}</option>
                    {selectableOrders.map((order) => (
                      <option key={order.workOrderId} value={order.workOrderId}>
                        {order.workOrderNumber} · {order.workOrderTitle}
                      </option>
                    ))}
                  </select>
                  {openOrders.isSuccess && selectableOrders.length === 0 && (
                    <span className="ui-meta--tiny">{t('No approved work orders for this workflow.')}</span>
                  )}
                </label>
                {form.workOrderId && <StartReadiness workOrderId={form.workOrderId} />}
                <label className="ui-field">
                  <span>{t('Target item')}</span>
                  <select
                    value={form.targetItemId}
                    onChange={(e) => setForm((f) => ({ ...f, targetItemId: e.target.value }))}
                  >
                    <option value="">{t('None')}</option>
                    {(itemsQuery.data ?? []).map((item) => (
                      <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>
                    ))}
                  </select>
                </label>
                <label className="ui-field">
                  <span>{t('Planned output qty *')}</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={form.plannedOutputQty}
                    onChange={(e) => setForm((f) => ({ ...f, plannedOutputQty: e.target.value }))}
                    required
                  />
                </label>
                {orderBomId && (
                  <span className="ui-small">
                    {t('Materials are planned from the work order\'s BOM')}
                    {orderBom ? <> <code>{orderBom.bomName} v{orderBom.bomVersion}</code></> : ''}.
                  </span>
                )}
                {bom && (
                  <label className="ui-inline ui-small">
                    <input
                      type="checkbox"
                      checked={form.useBom}
                      onChange={(e) => setForm((f) => ({ ...f, useBom: e.target.checked }))}
                    />
                    <span>
                      {t('Plan materials from BOM')} <code>{bom.bomName} v{bom.bomVersion}</code>
                    </span>
                  </label>
                )}
                <label className="ui-field">
                  <span>{t('Run type')}</span>
                  <select value={form.runType} onChange={(e) => setForm((f) => ({ ...f, runType: e.target.value }))}>
                    {RUN_TYPES.map((type) => <option key={type} value={type}>{nameOf('runType', type)}</option>)}
                  </select>
                </label>
                <button type="submit" disabled={startMutation.isPending || !selectedRevisionId} data-act="top">
                  {startMutation.isPending ? t('Starting...') : t('Start')}
                </button>
                {startMutation.isError && (
                  <p className="ui-danger ui-caption ui-flush">
                    {errorMessage(startMutation.error, t('Failed to start run.'))}
                  </p>
                )}
              </form>
              <p className="inspector-hint ui-caption ui-mb0">
                {t('Starting a run checks')} <Link to={`/projects/${projectId}/rules`} className="ui-accent">{t('flow rules')}</Link>{' '}
                {t('for this project, workflow, and target item.')}
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
