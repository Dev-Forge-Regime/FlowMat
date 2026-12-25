import { dateLocale } from '../../../shared/lib/dateLocale'
import { useMemo } from 'react'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { rawFlowRunEventsJson, validatedFlowRunEventPayloadJson, type FlowRunEvent } from '../model/flowRunEventsJson'
import { FlowRunEventTimeline } from './FlowRunEventTimeline'
import { FlowRunJsonValue } from './FlowRunJsonValue'
import { t, nameOf } from '../../../shared/i18n/t'

type EventStep = { stepId: string; nodeId: string; sequenceNo: number }
type EventNode = { processId: string; processName: string }
type EventConnection = { connectionId: string; label: string }

/** Why a connection was filtered, as routing recorded it (docs/domain/process-port-connection-contract.md). */
function filteredReason(reason: unknown): string {
  switch (reason) {
    case 'loop_limit': return t('loop limit reached')
    case 'exclusive_not_chosen': return t('another route was taken')
    case 'default_not_needed': return t('default route not needed')
    case 'split_empty': return t('its share is 0')
    case 'loss_empty': return t('all lost on the way')
    default: return t('condition false')
  }
}

function filteredConnectionDetail(event: FlowRunEvent, connections: readonly EventConnection[]): string {
  if (event.eventType !== 'connection_filtered' || !event.payload
    || typeof event.payload !== 'object' || !('connectionId' in event.payload)
    || typeof event.payload.connectionId !== 'string') return ''
  const id = event.payload.connectionId
  return ` · ${connections.find((connection) => connection.connectionId === id)?.label ?? id.slice(0, 8)} (${filteredReason('reason' in event.payload ? event.payload.reason : undefined)})`
}

function FlowRunEventPayload({ event }: { event: FlowRunEvent }) {
  let json: string | null | undefined
  try {
    json = validatedFlowRunEventPayloadJson(event.payloadJson)
  } catch {
    return <p>{t('Event payload JSON is invalid. The payload cannot be displayed.')}</p>
  }
  return <FlowRunJsonValue label={t('Event payload')} json={json} value={event.payload} showAbsent />
}

export function FlowRunEventLog({
  runId, workflowRevisionId, events, steps, nodes, connections,
  eventTypeFilter, eventStepFilter, onEventTypeFilterChange, onEventStepFilterChange,
  isLoading, isError, error,
}: {
  runId: string
  workflowRevisionId: string | undefined
  events: readonly FlowRunEvent[]
  steps: readonly EventStep[]
  nodes: readonly EventNode[]
  connections: readonly EventConnection[]
  eventTypeFilter: string
  eventStepFilter: string
  onEventTypeFilterChange: (value: string) => void
  onEventStepFilterChange: (value: string) => void
  isLoading: boolean
  isError: boolean
  error: unknown
}) {
  const eventTypes = [...new Set(events.map((event) => event.eventType))].sort()
  const selectedEventTypeFilter = eventTypes.includes(eventTypeFilter) ? eventTypeFilter : ''
  const selectedEventStepFilter = steps.some((step) => step.stepId === eventStepFilter) ? eventStepFilter : ''
  const visibleEvents = useMemo(() => events.filter((event) =>
    (!selectedEventTypeFilter || event.eventType === selectedEventTypeFilter)
    && (!selectedEventStepFilter || event.stepId === selectedEventStepFilter)),
  [events, selectedEventTypeFilter, selectedEventStepFilter])
  const { download: eventDownload, error: eventDownloadError } = useMemo(() => {
    try {
      return { download: rawFlowRunEventsJson({
        flowRunId: runId, workflowRevisionId, events: visibleEvents,
      }), error: '' }
    } catch (error) {
      return { download: undefined, error: errorMessage(error, t('Could not prepare the event JSON download.')) }
    }
  }, [runId, workflowRevisionId, visibleEvents])

  function downloadVisibleEvents() {
    if (!eventDownload || isError) return
    const url = URL.createObjectURL(new Blob([eventDownload.json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `flow-run-${runId}-events.json`
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  return <>
    <h3 className="ui-mb0">{t('Events')}</h3>
    {isLoading && <p>{t('Loading events...')}</p>}
    {isError && <p role="alert">{errorMessage(error, t('Could not load events.'))}</p>}
    {events.length > 0 && <div className="ui-control-row">
      <label>{t('Event type')}
        <select value={selectedEventTypeFilter} onChange={(event) => onEventTypeFilterChange(event.target.value)}>
          <option value="">{t('All types')}</option>
          {eventTypes.map((type) => <option key={type} value={type}>{nameOf('runEvent', type)}</option>)}
        </select>
      </label>
      <label>{t('Event step')}
        <select value={selectedEventStepFilter} onChange={(event) => onEventStepFilterChange(event.target.value)}>
          <option value="">{t('All steps')}</option>
          {steps.map((step) => <option key={step.stepId} value={step.stepId}>
            {t('Step {sequenceNo}', { sequenceNo: step.sequenceNo })} · {nodes.find((node) => node.processId === step.nodeId)?.processName ?? step.nodeId}
          </option>)}
        </select>
      </label>
      <span role="status">{t('{shown} of {total} events', { shown: visibleEvents.length, total: events.length })}</span>
      <button type="button" disabled={visibleEvents.length === 0 || !eventDownload}
        onClick={downloadVisibleEvents}>{t('Download visible events (JSON)')}</button>
    </div>}
    <FlowRunEventTimeline events={visibleEvents} steps={steps} nodes={nodes} />
    {eventDownloadError && <p role="alert">{eventDownloadError}</p>}
    {eventDownload?.legacy && visibleEvents.length > 0 && <p className="inspector-hint">
      {t('Legacy event JSON response: numeric precision may already be lost in the download.')}
    </p>}
    <ol className="ui-mt0">
      {visibleEvents.map((event) => (
        <li key={event.eventId}><details>
          <summary>{new Date(event.occurredAt).toLocaleString(dateLocale())} · {nameOf('runEvent', event.eventType)}
            {filteredConnectionDetail(event, connections)}
            {event.stepId ? ` · ${t('step #{step}', { step: steps.find((step) => step.stepId === event.stepId)?.sequenceNo
              ?? event.stepId.slice(0, 8) })}` : ''} · {event.actorId}</summary>
          <div>{t('Actor: {type} · {id}', { type: event.actorType ? nameOf('actorType', event.actorType) : t('unknown'), id: event.actorId })}</div>
          {event.requestId && <div>{t('Request ID: {id}', { id: event.requestId })}</div>}
          <FlowRunEventPayload event={event} />
        </details></li>
      ))}
    </ol>
  </>
}
