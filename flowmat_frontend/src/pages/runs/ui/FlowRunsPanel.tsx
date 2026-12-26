import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { dateLocale } from '../../../shared/lib/dateLocale'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { httpClient } from '../../../shared/api/httpClient'
import { usePagedList } from '../../../shared/api/pagedList'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { revisionLoops, stepPasses } from '../../../entities/workflow/model/flowLoops'
import { delayText, heldText } from '../model/delayText'
import { flowRunNumberDisplay, rawFlowRunJsonBody } from '../model/flowRunJson'
import type { FlowRunEvent } from '../model/flowRunEventsJson'
import { pinnedHttpBinding } from '../../../entities/connector/model/httpExecutionState'
import { rawRunInputBody } from '../../../entities/connector/model/connectorForms'
import { FlowRunHttpExecutionPanel } from './FlowRunHttpExecutionPanel'
import { FlowRunExecutorPanel, pinnedExecutor } from './FlowRunExecutorPanel'
import { FlowRunResultPanel } from './FlowRunResultPanel'
import { FlowRunEventLog } from './FlowRunEventLog'
import { FlowRunJsonValue } from './FlowRunJsonValue'
import type { ApiEnvelope, WorkflowDto, WorkflowRevisionDetailDto, WorkflowRevisionDto } from '../../../shared/types/api'
import { MoreRows } from '../../../shared/ui/PagedList'
import { nameOf, t } from '../../../shared/i18n/t'

type FlowRun = {
  flowRunId: string
  workflowId: string
  workflowRevisionId: string
  productionRunId: string | null
  runType: string
  executionMode: 'manual' | 'graph'
  status: string
  inputPayload: unknown | null
  outputPayload: unknown | null
  inputPayloadJson?: string | null
  outputPayloadJson?: string | null
  startedAt: string
  endedAt: string | null
  /** A loop stopped at its pass limit, and the nodes it kept from another pass (ADR-086 decision 2); absent before it. */
  loopLimitReached?: boolean
  loopLimitNodeIds?: string[]
}

type FlowRunStep = {
  stepId: string
  nodeId: string
  sourceConnectionId: string | null
  sourceStepId: string | null
  sequenceNo: number
  status: string
  scheduledAt: string | null
  errorCode: string | null
  errorMessage: string | null
  inputSnapshot: unknown
  outputSnapshot: unknown
  inputSnapshotJson?: string | null
  outputSnapshotJson?: string | null
  /** A Join step's branches that can still bring something, 0 once passed; absent for other steps (ADR-007). */
  joinWaiting?: number | null
}

/**
 * A Join step's line (docs/architecture/adr/ADR-007-join-gateway.md decision 11): the steps that arrived and, while it
 * waits, how many branches can still bring something.
 */
function joinLine(step: FlowRunStep, steps: FlowRunStep[]): string {
  const arrivals = (step.inputSnapshot as { arrivals?: { sourceStepId?: string }[] } | null)?.arrivals
  const from = Array.isArray(arrivals) ? arrivals.map((arrival) => {
    const source = steps.find((one) => one.stepId === arrival.sourceStepId)
    return source ? `#${source.sequenceNo}` : (arrival.sourceStepId ?? '').slice(0, 8)
  }) : []
  const joined = from.length === 1 ? t('joins step {steps}', { steps: from.join(', ') }) : t('joins steps {steps}', { steps: from.join(', ') })
  if (step.status !== 'planned') return joined
  const waiting = step.joinWaiting === 1 ? t('waiting for {count} branch', { count: step.joinWaiting }) : t('waiting for {count} branches', { count: step.joinWaiting ?? 0 })
  return `${joined} · ${waiting}`
}

type FlowRunStepLineage = {
  step: FlowRunStep
  ancestors: FlowRunStep[]
  descendants: FlowRunStep[]
}

type FlowRunRoutePreview = {
  connectionId: string
  targetNodeId: string
  willRoute: boolean
}

type FlowRunAttempt = {
  attemptId: string
  attemptNo: number
  status: string
  startedAt: string | null
  endedAt: string | null
  retryAt: string | null
  errorCode: string | null
  errorMessage: string | null
  /** When a running attempt times out (docs/domain/flow-run-execution-policy.md EP7). */
  timeoutAt?: string | null
  /** When a production-linked attempt was marked late for passing it; it keeps running (docs/domain/flow-run.md F12). */
  overdueAt?: string | null
}

type NodeOption = { processId: string; processName: string }

/**
 * The connection delay that set a step's scheduled time (docs/architecture/adr/ADR-010-connection-delay.md decision 9), as
 * long as nobody rescheduled it since, and whether it was then held to the work order equipment's next working time
 * (docs/architecture/adr/ADR-015-shift-aware-delay.md decision 5).
 */
function delayLine(step: FlowRunStep, events: FlowRunEvent[]): string {
  const scheduled = events.filter((event) => event.eventType === 'step_scheduled' && event.stepId === step.stepId)
  const latest = scheduled[scheduled.length - 1]
  const payload = latest?.payload as
    { reason?: unknown; delaySeconds?: unknown; readyAt?: unknown; equipmentId?: unknown; crew?: unknown } | null | undefined
  if (payload?.reason !== 'connection_delay' || typeof payload.delaySeconds !== 'number' || payload.delaySeconds <= 0) return ''
  return ` · ${t('after a {delay} delay', { delay: delayText(payload.delaySeconds) })}${heldText(payload)}`
}

type ConnectionOption = { connectionId: string; label: string; failurePolicy: string; splitKind: string | null }

/**
 * What the step received when it is not what was sent on: a Split's share (docs/architecture/adr/ADR-008-quantity-split.md
 * decision 11) and what its connection lost on the way (docs/architecture/adr/ADR-009-connection-loss-rate.md decision 10).
 * A Join's arrivals have their own line.
 */
function receivedLine(step: FlowRunStep, connections: ConnectionOption[], events: FlowRunEvent[]): {
  text: string; legacy: boolean; unavailable: boolean
} | null {
  if (step.joinWaiting != null) return null
  const lossEvent = events.find((event) => event.eventType === 'transfer_loss' && event.stepId === step.sourceStepId
    && (event.payload as { connectionId?: unknown } | null)?.connectionId === step.sourceConnectionId)
  const loss = lossEvent?.payload as { lost?: unknown } | undefined
  const split = connections.find((connection) => connection.connectionId === step.sourceConnectionId)?.splitKind
  if (!split && !loss) return null
  const input = step.inputSnapshot as { quantity?: unknown; unit?: unknown } | null
  if (typeof input?.quantity !== 'number') return null
  const unit = typeof input.unit === 'string' ? ` ${input.unit}` : ''
  const received = flowRunNumberDisplay(step.inputSnapshotJson, 'quantity', input.quantity)
  const lost = typeof loss?.lost === 'number'
    ? flowRunNumberDisplay(lossEvent?.payloadJson, 'lost', loss.lost) : undefined
  const receivedText = received.text === null ? t('received quantity unavailable') : t('received {quantity}', { quantity: `${received.text}${unit}` })
  const lostText = lost ? lost.text === null ? t('lost quantity unavailable') : t('lost {quantity}', { quantity: `${lost.text}${unit}` }) : null
  return { text: `${receivedText}${lostText ? ` · ${lostText}` : ''}`, legacy: received.legacy || Boolean(lost?.legacy),
    unavailable: received.text === null || lost?.text === null }
}

function revisionNodes(snapshot: unknown): NodeOption[] {
  if (!snapshot || typeof snapshot !== 'object' || !('processes' in snapshot)) return []
  const processes = snapshot.processes
  if (!Array.isArray(processes)) return []
  return processes.flatMap((value: unknown) => {
    if (!value || typeof value !== 'object' || !('processId' in value) || typeof value.processId !== 'string') return []
    const name = 'processName' in value && typeof value.processName === 'string' ? value.processName : value.processId
    return [{ processId: value.processId, processName: name }]
  })
}

function revisionConnections(snapshot: unknown): ConnectionOption[] {
  if (!snapshot || typeof snapshot !== 'object' || !('connections' in snapshot)) return []
  if (!Array.isArray(snapshot.connections)) return []
  return snapshot.connections.flatMap((value: unknown) => {
    if (!value || typeof value !== 'object' || !('connectionId' in value) || typeof value.connectionId !== 'string') return []
    const label = 'connectionLabel' in value && typeof value.connectionLabel === 'string' && value.connectionLabel.trim()
      ? value.connectionLabel : value.connectionId.slice(0, 8)
    const failurePolicy = 'failurePolicy' in value && typeof value.failurePolicy === 'string'
      ? value.failurePolicy : 'stop'
    const splitKind = 'splitKind' in value && typeof value.splitKind === 'string' ? value.splitKind : null
    return [{ connectionId: value.connectionId, label, failurePolicy, splitKind }]
  })
}

async function getData<T>(path: string): Promise<T> {
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<T>>(path))
}

async function postData<T>(path: string, body?: unknown): Promise<T> {
  return unwrapApiResponse(await httpClient.post<ApiEnvelope<T>>(path, body))
}

async function postJsonData<T>(path: string, json: string): Promise<T> {
  return unwrapApiResponse(await httpClient.postJson<ApiEnvelope<T>>(path, json))
}

async function putData<T>(path: string, body: unknown): Promise<T> {
  return unwrapApiResponse(await httpClient.put<ApiEnvelope<T>>(path, body))
}

function localSchedule(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function scheduledAtIso(value: string): string | null {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new Error(t('Enter a valid scheduled start.'))
  return date.toISOString()
}

type FlowRunAction = { runId: string } & (
  { path: string; body?: unknown; json?: never } | { path: string; json: string; body?: never }
)

export function FlowRunsPanel({
  projectId,
  workflowId,
  workflows,
  revisions,
  onSelectWorkflow,
}: {
  projectId: string
  workflowId: string
  workflows: WorkflowDto[]
  revisions: WorkflowRevisionDto[]
  onSelectWorkflow: (workflowId: string) => void
}) {
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedRunId = searchParams.get('flowRunId') ?? ''
  const requestedStepId = searchParams.get('stepId') ?? ''
  const stepElements = useRef(new Map<string, HTMLDivElement>())
  const mounted = useRef(false)
  const selectionVersion = useRef(0)
  const activeRunId = useRef('')
  const stepDraftVersion = useRef(0)
  const scheduleEditVersion = useRef(0)
  const previewVersion = useRef(0)
  const [revisionId, setRevisionId] = useState('')
  const [runType, setRunType] = useState('test')
  const [executionMode, setExecutionMode] = useState<'manual' | 'graph'>('manual')
  const [runInputJson, setRunInputJson] = useState('{}')
  const [nodeId, setNodeId] = useState('')
  const [inputJson, setInputJson] = useState('{}')
  const [stepScheduledAt, setStepScheduledAt] = useState('')
  const [scheduleEditStepId, setScheduleEditStepId] = useState('')
  const [scheduleEditValue, setScheduleEditValue] = useState('')
  const [outputJsonByStep, setOutputJsonByStep] = useState<Record<string, string>>({})
  const [runOutputJsonByRun, setRunOutputJsonByRun] = useState<Record<string, string>>({})
  const [errorCodeByStep, setErrorCodeByStep] = useState<Record<string, string>>({})
  const [errorMessageByStep, setErrorMessageByStep] = useState<Record<string, string>>({})
  const [runErrorCode, setRunErrorCode] = useState('MANUAL_FAILURE')
  const [runStopReason, setRunStopReason] = useState('')
  const [formError, setFormError] = useState('')
  const [previewPending, setPreviewPending] = useState(false)
  const [routePreview, setRoutePreview] = useState<{
    runId: string; stepId: string; outputJson: string; decisions: FlowRunRoutePreview[]
  } | null>(null)
  const [eventTypeFilter, setEventTypeFilter] = useState('')
  const [eventStepFilter, setEventStepFilter] = useState('')

  const invalidatePreview = useCallback(() => {
    previewVersion.current += 1
    setRoutePreview(null)
    setPreviewPending(false)
  }, [])

  const published = revisions.filter((revision) => revision.status === 'published')
  const selectedRevisionId = published.some((revision) => revision.workflowRevisionId === revisionId)
    ? revisionId : published[0]?.workflowRevisionId ?? ''
  const runsQuery = usePagedList<FlowRun>(['flow-runs', workflowId], '/flow-runs',
    { workflowId: workflows.some((workflow) => workflow.workflowId === workflowId) ? workflowId : '' }, {})
  const listed = !runsQuery.isError ? runsQuery.data?.pages.flatMap((page) => page.items) ?? [] : []
  // The run in the address may be older than the pages read; then it is read by itself, if it is one of this workflow's.
  const requestedQuery = useQuery({
    queryKey: ['flow-runs', workflowId, 'one', requestedRunId],
    queryFn: () => getData<FlowRun>(`/flow-runs/${encodeURIComponent(requestedRunId ?? '')}`),
    enabled: Boolean(requestedRunId && runsQuery.isSuccess && !listed.some((run) => run.flowRunId === requestedRunId)),
    retry: false,
  })
  const older = !requestedQuery.isError && requestedQuery.data?.workflowId === workflowId
    && !listed.some((run) => run.flowRunId === requestedRunId) ? requestedQuery.data : null
  const runs = older ? [...listed, older] : listed
  const selectedRunId = requestedRunId
    ? runs.some((run) => run.flowRunId === requestedRunId) ? requestedRunId : ''
    : runs[0]?.flowRunId ?? ''
  const selectedRun = runs.find((run) => run.flowRunId === selectedRunId)
  const basePath = `/flow-runs/${encodeURIComponent(selectedRunId)}`
  const stepsQuery = useQuery({
    queryKey: ['flow-run-steps', selectedRunId],
    queryFn: () => getData<FlowRunStep[]>(`${basePath}/steps`),
    enabled: Boolean(selectedRunId),
  })
  const eventsQuery = useQuery({
    queryKey: ['flow-run-events', selectedRunId],
    queryFn: () => getData<FlowRunEvent[]>(`${basePath}/events`),
    enabled: Boolean(selectedRunId),
  })
  const revisionQuery = useQuery({
    queryKey: ['workflow-revision', workflowId, selectedRun?.workflowRevisionId],
    queryFn: () => getData<WorkflowRevisionDetailDto>(
      `/workflows/${encodeURIComponent(workflowId)}/revisions/${encodeURIComponent(selectedRun!.workflowRevisionId)}`,
    ),
    enabled: Boolean(workflowId && selectedRun?.workflowRevisionId),
  })
  const nodes = revisionNodes(!revisionQuery.isError ? revisionQuery.data?.snapshot : undefined)
  const connections = useMemo(() => revisionConnections(!revisionQuery.isError ? revisionQuery.data?.snapshot : undefined),
    [revisionQuery.isError, revisionQuery.data?.snapshot])
  const selectedNodeId = nodes.some((node) => node.processId === nodeId) ? nodeId : nodes[0]?.processId ?? ''
  const steps = useMemo(() => !stepsQuery.isError ? stepsQuery.data ?? [] : [],
    [stepsQuery.isError, stepsQuery.data])
  const events = useMemo(() => !eventsQuery.isError ? eventsQuery.data ?? [] : [],
    [eventsQuery.isError, eventsQuery.data])
  const loops = useMemo(() => revisionLoops(!revisionQuery.isError ? revisionQuery.data?.snapshot : undefined),
    [revisionQuery.isError, revisionQuery.data?.snapshot])
  const passes = useMemo(() => stepPasses(steps, loops.onLoop), [steps, loops])
  const transferSummaries = useMemo(() => new Map(steps.map((step) =>
    [step.stepId, receivedLine(step, connections, events)] as const)), [steps, connections, events])
  const outputForStep = (stepId: string) => outputJsonByStep[`${selectedRunId}:${stepId}`] ?? '{}'
  const outputForRun = runOutputJsonByRun[selectedRunId] ?? '{}'
  const errorCodeForStep = (stepId: string) => errorCodeByStep[`${selectedRunId}:${stepId}`] ?? 'MANUAL_FAILURE'
  const errorMessageForStep = (stepId: string) => errorMessageByStep[`${selectedRunId}:${stepId}`] ?? ''
  const expandedStepId = steps.some((step) => step.stepId === requestedStepId) ? requestedStepId : ''
  const attemptsQuery = useQuery({
    queryKey: ['flow-run-attempts', selectedRunId, expandedStepId],
    queryFn: () => getData<FlowRunAttempt[]>(`${basePath}/steps/${encodeURIComponent(expandedStepId)}/attempts`),
    enabled: Boolean(selectedRunId && expandedStepId),
  })
  const lineageQuery = useQuery({
    queryKey: ['flow-run-lineage', selectedRunId, expandedStepId],
    queryFn: () => getData<FlowRunStepLineage>(`${basePath}/steps/${encodeURIComponent(expandedStepId)}/lineage`),
    enabled: Boolean(selectedRunId && expandedStepId && selectedRun?.executionMode === 'graph'),
  })

  function setRunId(id: string) {
    const params = new URLSearchParams(searchParams)
    params.set('flowRunId', id)
    params.delete('stepId')
    setSearchParams(params, { replace: true })
  }

  function setExpandedStepId(id: string) {
    const params = new URLSearchParams(searchParams)
    if (id) params.set('stepId', id)
    else params.delete('stepId')
    setSearchParams(params, { replace: true })
  }

  useEffect(() => {
    if (expandedStepId) stepElements.current.get(expandedStepId)?.scrollIntoView({ block: 'nearest' })
  }, [selectedRunId, expandedStepId])

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  useEffect(() => {
    selectionVersion.current += 1
  }, [searchParams])

  useEffect(() => {
    activeRunId.current = selectedRunId
    scheduleEditVersion.current += 1
    invalidatePreview()
  }, [searchParams, selectedRunId, invalidatePreview])

  function isCurrentRun(runId: string, version: number) {
    return mounted.current && activeRunId.current === runId && selectionVersion.current === version
  }

  async function refreshRun(id: string) {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['flow-runs', workflowId] }),
      queryClient.invalidateQueries({ queryKey: ['flow-run-steps', id] }),
      queryClient.invalidateQueries({ queryKey: ['flow-run-events', id] }),
      queryClient.invalidateQueries({ queryKey: ['flow-run-attempts', id] }),
      queryClient.invalidateQueries({ queryKey: ['flow-run-lineage', id] }),
    ])
  }

  const startMutation = useMutation({
    onMutate: () => ({ selectionVersion: selectionVersion.current }),
    mutationFn: async () => unwrapApiResponse(await httpClient.postJson<ApiEnvelope<FlowRun>>(
      executionMode === 'graph' ? '/flow-runs/graph' : '/flow-runs',
      rawRunInputBody({ workflowId, workflowRevisionId: selectedRevisionId, runType }, runInputJson),
    )),
    onSuccess: async (run, _, context) => {
      if (mounted.current && context?.selectionVersion === selectionVersion.current) {
        setRunId(run.flowRunId)
        setScheduleEditStepId('')
        setEventTypeFilter('')
        setEventStepFilter('')
      }
      await refreshRun(run.flowRunId)
    },
  })
  const actionMutation = useMutation({
    mutationFn: (action: FlowRunAction) => action.json === undefined
      ? postData<unknown>(action.path, action.body) : postJsonData<unknown>(action.path, action.json),
    onSuccess: async (_, variables) => { await refreshRun(variables.runId) },
  })
  const scheduleMutation = useMutation({
    mutationFn: ({ runId, stepId, scheduledAt }: {
      runId: string; stepId: string; scheduledAt: string | null; editVersion: number; selectionVersion: number
    }) =>
      putData<FlowRunStep>(`/flow-runs/${encodeURIComponent(runId)}/steps/${encodeURIComponent(stepId)}/schedule`,
        { scheduledAt }),
    onSuccess: async (_, variables) => {
      if (isCurrentRun(variables.runId, variables.selectionVersion)
        && variables.editVersion === scheduleEditVersion.current) setScheduleEditStepId('')
      await refreshRun(variables.runId)
    },
  })

  async function createStep(event: FormEvent) {
    event.preventDefault()
    const runId = selectedRunId
    const selection = selectionVersion.current
    const draftVersion = stepDraftVersion.current
    setFormError('')
    try {
      await actionMutation.mutateAsync({ runId, path: `${basePath}/steps`, json: rawFlowRunJsonBody(
        'inputSnapshot', inputJson, { nodeId: selectedNodeId, scheduledAt: scheduledAtIso(stepScheduledAt) },
      ) })
      if (isCurrentRun(runId, selection) && draftVersion === stepDraftVersion.current) {
        setInputJson('{}')
        setStepScheduledAt('')
      }
    } catch (error) {
      if (isCurrentRun(runId, selection) && draftVersion === stepDraftVersion.current) {
        setFormError(errorMessage(error, t('Could not create the step.')))
      }
    }
  }

  function saveSchedule(stepId: string) {
    setFormError('')
    try {
      const scheduledAt = scheduledAtIso(scheduleEditValue)
      invalidatePreview()
      scheduleMutation.mutate({ runId: selectedRunId, stepId, scheduledAt,
        editVersion: scheduleEditVersion.current, selectionVersion: selectionVersion.current })
    } catch (error) {
      setFormError(errorMessage(error, t('Could not save the schedule.')))
    }
  }

  async function act(path: string, body?: unknown) {
    await performAction({ runId: selectedRunId, path, body })
  }

  async function performAction(action: FlowRunAction) {
    const version = selectionVersion.current
    setFormError('')
    invalidatePreview()
    try {
      await actionMutation.mutateAsync(action)
    } catch (error) {
      if (isCurrentRun(action.runId, version)) setFormError(errorMessage(error, t('Could not update the run.')))
    }
  }

  async function completeStep(stepId: string) {
    try {
      await performAction({ runId: selectedRunId, path: `${basePath}/steps/${encodeURIComponent(stepId)}/complete`,
        json: rawFlowRunJsonBody('outputSnapshot', outputForStep(stepId)) })
    } catch (error) {
      setFormError(errorMessage(error, t('Enter valid JSON before completing the step.')))
    }
  }

  async function finishRun() {
    try {
      await performAction({ runId: selectedRunId, path: `${basePath}/finish`, json: rawFlowRunJsonBody('outputPayload', outputForRun) })
    } catch (error) {
      setFormError(errorMessage(error, t('Enter valid JSON before finishing the run.')))
    }
  }

  async function previewStep(stepId: string) {
    const runId = selectedRunId
    const selection = selectionVersion.current
    setFormError('')
    invalidatePreview()
    const version = previewVersion.current
    setPreviewPending(true)
    try {
      const value = outputForStep(stepId)
      const decisions = await postJsonData<FlowRunRoutePreview[]>(
        `${basePath}/steps/${encodeURIComponent(stepId)}/preview`,
        rawFlowRunJsonBody('outputSnapshot', value),
      )
      if (isCurrentRun(runId, selection) && version === previewVersion.current) {
        setRoutePreview({ runId, stepId, outputJson: value, decisions })
      }
    } catch (error) {
      if (isCurrentRun(runId, selection) && version === previewVersion.current) {
        setFormError(errorMessage(error, t('Could not preview the route.')))
      }
    } finally {
      if (mounted.current && version === previewVersion.current) setPreviewPending(false)
    }
  }

  if (workflows.length === 0) return <p className="inspector-hint">{t('Create a workflow before starting a Flow Run.')}</p>

  return (
    <section className="ui-stack--roomy">
      <label className="ui-field ui-field--narrow">
        {t('Workflow')}
        <select value={workflowId} onChange={(event) => onSelectWorkflow(event.target.value)}>
          {workflows.map((workflow) => (
            <option key={workflow.workflowId} value={workflow.workflowId}>{workflow.workflowName}</option>
          ))}
        </select>
      </label>

      <form onSubmit={(event) => { event.preventDefault(); void startMutation.mutateAsync().catch(() => undefined) }}
        className="ui-toolbar-end ui-toolbar-end--spaced">
        <label className="ui-field">{t('Published revision')}
          <select value={selectedRevisionId} onChange={(event) => setRevisionId(event.target.value)}>
            {published.length === 0 && <option value="">{t('None')}</option>}
            {published.map((revision) => (
              <option key={revision.workflowRevisionId} value={revision.workflowRevisionId}>v{revision.revisionNo}</option>
            ))}
          </select>
        </label>
        <label className="ui-field">{t('Run type')}
          <select value={runType} onChange={(event) => setRunType(event.target.value)}>
            {['test', 'simulation', 'dry_run', 'actual'].map((type) => <option key={type} value={type}>{nameOf('runType', type)}</option>)}
          </select>
        </label>
        <label className="ui-field">{t('Execution mode')}
          <select value={executionMode} onChange={(event) => setExecutionMode(event.target.value as 'manual' | 'graph')}>
            <option value="graph">{t('Graph (route from published revision)')}</option>
            <option value="manual">{t('Manual (record steps yourself)')}</option>
          </select>
        </label>
        <label className="ui-field ui-field--long">
          {executionMode === 'graph' ? t('Run input (JSON object)') : t('Run input (JSON)')}
          <textarea value={runInputJson} onChange={(event) => setRunInputJson(event.target.value)} rows={2} />
        </label>
        <button type="submit" disabled={!selectedRevisionId || startMutation.isPending}>{t('Start Flow Run')}</button>
      </form>
      {startMutation.isError && <p role="alert">{errorMessage(startMutation.error, t('Could not start the run.'))}</p>}

      {runsQuery.isLoading && <p>{t('Loading Flow Runs...')}</p>}
      {runsQuery.isError && <p role="alert">{errorMessage(runsQuery.error, t('Could not load Flow Runs.'))}</p>}
      {requestedRunId && !selectedRunId && !runsQuery.isPending && !runsQuery.isFetching && !runsQuery.isError && !requestedQuery.isFetching
        && <p role="alert">{t('Requested Flow Run is unavailable.')}</p>}
      {runs.length === 0 && !runsQuery.isLoading && <p className="inspector-hint">{t('No Flow Runs for this workflow.')}</p>}
      {runs.length > 0 && (
        <label className="ui-field ui-field--medium">{t('Flow Run')}
          <select value={selectedRunId} onChange={(event) => {
            setRunId(event.target.value); invalidatePreview()
            setEventTypeFilter(''); setEventStepFilter('')
            setScheduleEditStepId('')
          }}>
            {!selectedRunId && <option value="">{t('Requested Flow Run is unavailable')}</option>}
            {runs.map((run) => (
              <option key={run.flowRunId} value={run.flowRunId}>
                {run.flowRunId.slice(0, 8)} · {nameOf('executionMode', run.executionMode ?? 'manual')} · {nameOf('runType', run.runType)} · {nameOf('flowRunStatus', run.status)} · {new Date(run.startedAt).toLocaleString(dateLocale())}
              </option>
            ))}
          </select>
        </label>
      )}
      <MoreRows query={runsQuery} shown={listed.length} />

      {selectedRun && (
        <>
          <div>{t('Revision v{revision}', { revision: revisions.find((revision) => revision.workflowRevisionId === selectedRun.workflowRevisionId)?.revisionNo ?? '?' })}
            {' · '}{t('Mode: {mode} · Status: {status}', { mode: nameOf('executionMode', selectedRun.executionMode ?? 'manual'), status: nameOf('flowRunStatus', selectedRun.status) })}
            {selectedRun.productionRunId && (
              <> · <Link to={`/projects/${projectId}/runs/${selectedRun.productionRunId}`}>{t('Open production run')}</Link></>
            )}
          </div>
          {selectedRun.loopLimitReached && <p role="note" className="ui-warning-note">
            {t('Loop limit reached at {nodes}', { nodes: (selectedRun.loopLimitNodeIds ?? [])
              .map((id) => nodes.find((node) => node.processId === id)?.processName ?? id).join(', ') })}
          </p>}
          <FlowRunJsonValue label={t('Run input')} json={selectedRun.inputPayloadJson} value={selectedRun.inputPayload} />
          <FlowRunJsonValue label={t('Final run output')} json={selectedRun.outputPayloadJson} value={selectedRun.outputPayload} />
          {!selectedRun.productionRunId && <FlowRunResultPanel runId={selectedRunId} runStatus={selectedRun.status}
            stepsVersion={steps.map((step) => `${step.stepId}:${step.status}`).join(',')} />}
          {selectedRun.status === 'running' && !selectedRun.productionRunId && selectedRun.executionMode !== 'graph' && (
            <>
              <form onSubmit={(event) => void createStep(event)} className="ui-run-form">
                <label>{t('Node in pinned revision')}
                  <select value={selectedNodeId} onChange={(event) => {
                    stepDraftVersion.current += 1
                    setNodeId(event.target.value)
                  }}>
                    {nodes.map((node) => <option key={node.processId} value={node.processId}>{node.processName}</option>)}
                  </select>
                </label>
                <label>{t('Input snapshot (JSON)')}
                  <textarea value={inputJson} onChange={(event) => {
                    stepDraftVersion.current += 1
                    setInputJson(event.target.value)
                  }} rows={2} />
                </label>
                <label>{t('Scheduled start (optional)')}
                  <input type="datetime-local" value={stepScheduledAt}
                    onChange={(event) => {
                      stepDraftVersion.current += 1
                      setStepScheduledAt(event.target.value)
                    }} />
                </label>
                <button type="submit" disabled={!selectedNodeId || actionMutation.isPending}>{t('Add planned step')}</button>
              </form>
              {revisionQuery.isError && <p role="alert">{errorMessage(revisionQuery.error, t('Could not load revision nodes.'))}</p>}
              {nodes.length === 0 && !revisionQuery.isLoading && <p className="inspector-hint">{t('This revision has no process nodes.')}</p>}
            </>
          )}

          <h3 className="ui-mb0">{t('Steps')}</h3>
          {stepsQuery.isLoading && <p>{t('Loading steps...')}</p>}
          {stepsQuery.isError && <p role="alert">{errorMessage(stepsQuery.error, t('Could not load steps.'))}</p>}
          {requestedStepId && !expandedStepId && !stepsQuery.isPending && !stepsQuery.isFetching && !stepsQuery.isError
            && <p role="alert">{t('Requested step is unavailable.')}</p>}
          {steps.length === 0 && !stepsQuery.isLoading && <p className="inspector-hint">{t('No steps recorded.')}</p>}
          {steps.map((step) => {
            const requiresBindingCheck = selectedRun.executionMode === 'graph' && selectedRun.runType === 'actual'
              && !selectedRun.productionRunId
            const bindingVerified = !requiresBindingCheck || (revisionQuery.isSuccess && !revisionQuery.isFetching
              && nodes.some((node) => node.processId === step.nodeId))
            const httpBinding = requiresBindingCheck && bindingVerified ? pinnedHttpBinding(revisionQuery.data?.snapshot, step.nodeId) : null
            // A node with an executor runs through it (ADR-082); an actual run takes no hand report for it.
            const executor = selectedRun.executionMode === 'graph' && !selectedRun.productionRunId && revisionQuery.isSuccess
              ? pinnedExecutor(revisionQuery.data?.snapshot, step.nodeId) : null
            const mayReportManually = bindingVerified && !httpBinding && !(executor && requiresBindingCheck)
            const transfer = transferSummaries.get(step.stepId)
            return (
            <div key={step.stepId} role="group" aria-label={t('Flow step {sequenceNo}', { sequenceNo: step.sequenceNo })} ref={(node) => {
              if (node) stepElements.current.set(step.stepId, node)
              else stepElements.current.delete(step.stepId)
            }} className="ui-step-card">
              <div className="ui-wrap-row">
                <strong>#{step.sequenceNo} {nodes.find((node) => node.processId === step.nodeId)?.processName ?? step.nodeId}</strong>
                <span>{nameOf('stepStatus', step.status)}</span>
                {passes.has(step.stepId) && <span>{t('Pass {pass}/{passes}', { pass: passes.get(step.stepId) ?? 1, passes: loops.passes })}</span>}
                {/* A planned step that keeps its last failure waits to retry (docs/domain/flow-run-execution-policy.md EP10). */}
                {step.status === 'planned' && step.errorCode && <span>{t('waiting to retry')}</span>}
                {step.scheduledAt && <span>{t('Scheduled: {time}', { time: new Date(step.scheduledAt).toLocaleString(dateLocale()) })}{delayLine(step, events)}</span>}
                {step.joinWaiting != null && <span>{joinLine(step, steps)}</span>}
                {step.sourceStepId && step.joinWaiting == null && <span title={step.sourceStepId}>
                  {t('from step #{step}', { step: steps.find((source) => source.stepId === step.sourceStepId)?.sequenceNo
                    ?? step.sourceStepId.slice(0, 8) })}
                </span>}
                {step.sourceConnectionId && step.joinWaiting == null && <span>
                  {t('via {connection}', { connection: connections.find((connection) => connection.connectionId === step.sourceConnectionId)?.label
                    ?? step.sourceConnectionId.slice(0, 8) })}
                  {' · '}{t('on failure: {policy}', { policy: nameOf('failurePolicy', connections.find((connection) => connection.connectionId === step.sourceConnectionId)?.failurePolicy
                    ?? 'stop') })}
                </span>}
                {transfer && <>
                  <span className="ui-long-text ui-bounded">{transfer.text}</span>
                  {transfer.legacy && <small className="inspector-hint">{t('Legacy transfer JSON: numeric precision may be inaccurate.')}</small>}
                  {!transfer.legacy && transfer.unavailable && <small className="inspector-hint">
                    {t('Exact transfer quantities are unavailable here. Check the input snapshot and loss event JSON details.')}
                  </small>}
                </>}
                {step.errorCode && <span role="alert">{step.errorCode}</span>}
                <button type="button" onClick={() => setExpandedStepId(expandedStepId === step.stepId ? '' : step.stepId)}>
                  {expandedStepId === step.stepId ? t('Hide attempts') : t('Show attempts')}
                </button>
                {selectedRun.status === 'running' && !selectedRun.productionRunId && (
                  <>
                    {step.status === 'planned' && step.joinWaiting == null && <button type="button" disabled={actionMutation.isPending}
                      onClick={() => void act(`${basePath}/steps/${encodeURIComponent(step.stepId)}/start`)}>{t('Start')}</button>}
                    {step.status === 'planned' && step.joinWaiting == null && <button type="button" disabled={scheduleMutation.isPending}
                      onClick={() => {
                        scheduleMutation.reset()
                        scheduleEditVersion.current += 1
                        setScheduleEditStepId(step.stepId)
                        setScheduleEditValue(localSchedule(step.scheduledAt))
                      }}>{t('Edit schedule')}</button>}
                    {step.status === 'failed' && selectedRun.executionMode !== 'graph' && <button type="button" disabled={actionMutation.isPending}
                      onClick={() => void act(`${basePath}/steps/${encodeURIComponent(step.stepId)}/retry`)}>{t('Retry')}</button>}
                    {step.status === 'running' && <>
                      {selectedRun.executionMode === 'graph' && <button type="button"
                        disabled={actionMutation.isPending || previewPending}
                        onClick={() => void previewStep(step.stepId)}>{t('Preview routes')}</button>}
                      {mayReportManually && <button type="button" disabled={actionMutation.isPending} onClick={() => void completeStep(step.stepId)}>{t('Complete')}</button>}
                      {mayReportManually && <button type="button" disabled={actionMutation.isPending || !errorCodeForStep(step.stepId).trim()}
                        onClick={() => void act(`${basePath}/steps/${encodeURIComponent(step.stepId)}/fail`,
                          { errorCode: errorCodeForStep(step.stepId),
                            errorMessage: errorMessageForStep(step.stepId) || null })}>{t('Fail')}</button>}
                    </>}
                  </>
                )}
              </div>
              {requiresBindingCheck && !bindingVerified && <p role={revisionQuery.isFetching || revisionQuery.isPending ? 'status' : 'alert'}>
                {revisionQuery.isFetching || revisionQuery.isPending
                  ? t('Checking the pinned revision before HTTP or manual reporting.')
                  : t('The pinned revision is unavailable. HTTP and manual reporting are blocked until this step can be verified.')}
              </p>}
              {step.status === 'planned' && scheduleEditStepId === step.stepId
                && <div className="ui-run-form ui-run-form--sub">
                <label>{t('Scheduled start for step #{step}', { step: step.sequenceNo })}
                  <input type="datetime-local" value={scheduleEditValue}
                    onChange={(event) => {
                      scheduleEditVersion.current += 1
                      setScheduleEditValue(event.target.value)
                    }} />
                </label>
                <div className="ui-flex-row">
                  <button type="button" disabled={scheduleMutation.isPending}
                    onClick={() => saveSchedule(step.stepId)}>{t('Save schedule')}</button>
                  <button type="button" onClick={() => {
                    scheduleEditVersion.current += 1
                    setScheduleEditStepId('')
                  }}>{t('Cancel edit')}</button>
                </div>
                {scheduleMutation.isError && scheduleMutation.variables?.editVersion === scheduleEditVersion.current
                  && isCurrentRun(scheduleMutation.variables.runId, scheduleMutation.variables.selectionVersion) && <p role="alert">
                  {errorMessage(scheduleMutation.error, t('Could not save the schedule.'))}
                </p>}
              </div>}
              {selectedRun.status === 'running' && !selectedRun.productionRunId && step.status === 'running' && mayReportManually && <div
                className="ui-run-form ui-run-form--sub">
                <label>{t('Output snapshot for step #{step} (JSON)', { step: step.sequenceNo })}
                  <textarea value={outputForStep(step.stepId)} onChange={(event) => {
                    setOutputJsonByStep((current) => ({
                      ...current, [`${selectedRunId}:${step.stepId}`]: event.target.value,
                    }))
                    invalidatePreview()
                  }} rows={2} />
                </label>
                <label>{t('Failure code for step #{step}', { step: step.sequenceNo })}
                  <input value={errorCodeForStep(step.stepId)} onChange={(event) => setErrorCodeByStep((current) => ({
                    ...current, [`${selectedRunId}:${step.stepId}`]: event.target.value,
                  }))} maxLength={100} />
                </label>
                <label>{t('Failure reason for step #{step}', { step: step.sequenceNo })}
                  <textarea value={errorMessageForStep(step.stepId)} onChange={(event) => setErrorMessageByStep((current) => ({
                    ...current, [`${selectedRunId}:${step.stepId}`]: event.target.value,
                  }))} maxLength={4000} rows={2} />
                </label>
                {selectedRun.executionMode === 'graph' && <p className="inspector-hint ui-flush">
                  {t('Routing reads quantity, unit, item and attrs from this object. Preview uses the pinned revision; completion checks it again.')}
                </p>}
              </div>}
              {selectedRun.status === 'running' && step.status === 'running'
                && routePreview?.runId === selectedRunId && routePreview.stepId === step.stepId
                && routePreview.outputJson === outputForStep(step.stepId) && <div role="status" className="ui-follow">
                  <strong>{t('Route preview')}</strong>
                  {routePreview.decisions.length === 0 && <div>{t('No outgoing connections.')}</div>}
                  {routePreview.decisions.map((decision) => <div key={decision.connectionId}>
                    {decision.willRoute ? t('Will route') : t('Condition false')}: {' '}
                    {connections.find((connection) => connection.connectionId === decision.connectionId)?.label
                      ?? decision.connectionId.slice(0, 8)} → {' '}
                    {nodes.find((node) => node.processId === decision.targetNodeId)?.processName
                      ?? decision.targetNodeId}
                  </div>)}
                </div>}
              {httpBinding && <FlowRunHttpExecutionPanel key={`${selectedRunId}:${step.stepId}`}
                projectId={projectId} runId={selectedRunId} stepId={step.stepId} sequenceNo={step.sequenceNo}
                runStatus={selectedRun.status} stepStatus={step.status} binding={httpBinding} />}
              {executor && <FlowRunExecutorPanel key={`exec:${selectedRunId}:${step.stepId}`} runId={selectedRunId}
                stepId={step.stepId} sequenceNo={step.sequenceNo} runStatus={selectedRun.status} stepStatus={step.status}
                executor={executor} onChanged={() => refreshRun(selectedRunId)} />}
              {expandedStepId === step.stepId && (
                <div className="ui-follow ui-small">
                  <FlowRunJsonValue label={t('Input snapshot')} json={step.inputSnapshotJson}
                    value={step.inputSnapshot} showAbsent />
                  <FlowRunJsonValue label={t('Output snapshot')} json={step.outputSnapshotJson} value={step.outputSnapshot} />
                  {step.errorMessage && <p role="alert">{translateServerMessage(step.errorMessage)}</p>}
                  {selectedRun.executionMode === 'graph' && <div>
                    <strong>{t('Execution path')}</strong>
                    {lineageQuery.isLoading && <span> {t('Loading path...')}</span>}
                    {lineageQuery.isError && <p role="alert">
                      {errorMessage(lineageQuery.error, t('Could not load the execution path.'))}
                    </p>}
                    {!lineageQuery.isError && lineageQuery.data && <>
                      <div>{t('Upstream: {steps}', { steps: lineageQuery.data.ancestors.length === 0 ? t('none')
                        : lineageQuery.data.ancestors.map((ancestor) => `#${ancestor.sequenceNo}`).join(' → ') })}</div>
                      <div>{t('Downstream: {steps}', { steps: lineageQuery.data.descendants.length === 0 ? t('none')
                        : lineageQuery.data.descendants.map((descendant) => `#${descendant.sequenceNo}`).join(', ') })}</div>
                    </>}
                  </div>}
                  {attemptsQuery.isLoading && <span>{t('Loading attempts...')}</span>}
                  {(!attemptsQuery.isError ? attemptsQuery.data ?? [] : []).map((attempt) => (
                    <div key={attempt.attemptId} className="ui-follow--snug">
                      <strong>{t('Attempt {number}: {status}', { number: attempt.attemptNo, status: nameOf('stepStatus', attempt.status) })}{attempt.errorCode ? ` (${attempt.errorCode})` : ''}</strong>
                      {attempt.startedAt && <div>{t('Started: {time}', { time: new Date(attempt.startedAt).toLocaleString(dateLocale()) })}</div>}
                      {attempt.endedAt && <div>{t('Ended: {time}', { time: new Date(attempt.endedAt).toLocaleString(dateLocale()) })}</div>}
                      {attempt.status === 'running' && attempt.timeoutAt
                        && <div>{selectedRun.productionRunId ? (attempt.overdueAt ? t('Late since') : t('Due by')) : t('Times out')}:{' '}
                          {new Date(attempt.timeoutAt).toLocaleString(dateLocale())}</div>}
                      {attempt.retryAt && <div>{t('Retry scheduled: {time}', { time: new Date(attempt.retryAt).toLocaleString(dateLocale()) })}</div>}
                      {attempt.errorMessage && <div>{t('Reason: {reason}', { reason: translateServerMessage(attempt.errorMessage) })}</div>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )})}
          {selectedRun.status === 'running' && !selectedRun.productionRunId && (
            <div className="ui-run-form">
              <label>{t('Final run output (JSON)')}
                <textarea value={outputForRun} onChange={(event) => setRunOutputJsonByRun((current) => ({
                  ...current, [selectedRunId]: event.target.value,
                }))} rows={2} />
              </label>
              <label>{t('Flow Run failure code')}
                <input value={runErrorCode} onChange={(event) => setRunErrorCode(event.target.value)} maxLength={100} />
              </label>
              <button type="button" disabled={actionMutation.isPending || stepsQuery.isLoading || stepsQuery.isError
                || steps.some((step) => step.status !== 'completed' && step.status !== 'skipped')}
                onClick={() => void finishRun()}>{t('Finish Flow Run')}</button>
              <label>{t('Reason for ending this run')}
                <textarea value={runStopReason} onChange={(event) => setRunStopReason(event.target.value)}
                  maxLength={4000} rows={2} />
              </label>
              <div className="ui-control-row">
                <button type="button" disabled={actionMutation.isPending || !runStopReason.trim()}
                  onClick={() => void act(`${basePath}/cancel`, { reason: runStopReason })}>{t('Cancel Flow Run')}</button>
                <button type="button" disabled={actionMutation.isPending || !runStopReason.trim() || !runErrorCode.trim()}
                  onClick={() => void act(`${basePath}/fail`, { errorCode: runErrorCode, errorMessage: runStopReason })}>
                  {t('Mark Flow Run failed')}
                </button>
              </div>
            </div>
          )}
          {formError && <p role="alert">{formError}</p>}

          <FlowRunEventLog runId={selectedRunId} workflowRevisionId={selectedRun.workflowRevisionId}
            events={events} steps={steps} nodes={nodes} connections={connections}
            eventTypeFilter={eventTypeFilter} eventStepFilter={eventStepFilter}
            onEventTypeFilterChange={setEventTypeFilter} onEventStepFilterChange={setEventStepFilter}
            isLoading={eventsQuery.isLoading} isError={eventsQuery.isError} error={eventsQuery.error} />
        </>
      )}
    </section>
  )
}
