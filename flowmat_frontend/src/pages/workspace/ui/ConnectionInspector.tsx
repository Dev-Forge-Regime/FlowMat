import { useEffect, useMemo, useRef, useState } from 'react'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { splitInput, type SplitKind } from '../model/splitShare'
import { lossPercentText, lossRateInput } from '../model/lossPercent'
import type {
  CanvasEdgeViewModel,
  DelayBasis,
  FlowRuleViewModel,
  UpdateProcessConnectionInput,
  RuleTargetInput,
} from '../../../entities/workflow/model/types'
import { declaredAttributes, useConditionCheck } from '../../../shared/lib/conditionLanguage'
import { ConditionCheckNote, conditionProblem } from './ConditionCheckNote'
import { t } from '../../../shared/i18n/t'

interface Props {
  edge: CanvasEdgeViewModel | null
  rules: FlowRuleViewModel[]
  onSubmit(input: UpdateProcessConnectionInput): Promise<void>
  onDelete(connectionId: string): Promise<void>
  onOpenRuleBuilder(target: RuleTargetInput): void
  focusLabel?: boolean
  /** The connection leaves an Exclusive gateway, so it can be the gateway's default (ADR-006). */
  sourceIsExclusive?: boolean
  /** The connection leaves a Split gateway, so it takes a share of what the Split divides (ADR-008). */
  sourceIsSplit?: boolean
  /** The schema of the output port it leaves, whose properties a condition's attrs must name; null without one. */
  sourceSchema?: Record<string, unknown> | null
}

const CONNECTION_TYPE_OPTIONS = [
  'material',
  'material_flow',
  'fluid_flow',
  'energy_flow',
  'data_flow',
  'event_flow',
  'control_flow',
  'human_flow',
  'equipment_flow',
]

export function ConnectionInspector({
  edge, onSubmit, onDelete, focusLabel, sourceIsExclusive = false, sourceIsSplit = false, sourceSchema = null,
}: Props) {
  const labelRef = useRef<HTMLInputElement>(null)
  const edgeIdRef = useRef<string | null>(null)
  const draftChangedRef = useRef(false)
  const savingRef = useRef(false)
  const [isSaving, setIsSaving] = useState(false)
  const [label, setLabel] = useState('')
  const [connectionType, setConnectionType] = useState('material')
  const [flowRate, setFlowRate] = useState('')
  const [unit, setUnit] = useState('')
  const [delayTimeSec, setDelayTimeSec] = useState('')
  const [delayBasis, setDelayBasis] = useState<DelayBasis>('elapsed')
  const [lossRate, setLossRate] = useState('')
  const [priority, setPriority] = useState('')
  const [conditionExpr, setConditionExpr] = useState('')
  const [capacity, setCapacity] = useState('')
  const [failurePolicy, setFailurePolicy] = useState<'stop' | 'skip' | 'retry'>('stop')
  const [defaultRoute, setDefaultRoute] = useState(false)
  const [splitKind, setSplitKind] = useState<SplitKind | ''>('')
  const [splitValue, setSplitValue] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  const conditionReport = useConditionCheck(conditionExpr, useMemo(() => declaredAttributes(sourceSchema), [sourceSchema]))

  useEffect(() => {
    if (focusLabel) setTimeout(() => labelRef.current?.focus(), 50)
  }, [focusLabel, edge?.id])

  useEffect(() => {
    if (!edge) {
      edgeIdRef.current = null
      draftChangedRef.current = false
      return
    }
    if (edgeIdRef.current === edge.id && draftChangedRef.current) return
    edgeIdRef.current = edge.id
    draftChangedRef.current = false
    setSaveError(null)
    setLabel(edge.label ?? '')
    setConnectionType(edge.connectionType ?? 'material')
    setFlowRate(edge.flowRate ?? '')
    setUnit(edge.unit ?? '')
    setDelayTimeSec(edge.delayTimeSec !== null ? String(edge.delayTimeSec) : '')
    setDelayBasis(edge.delayBasis ?? 'elapsed')
    setLossRate(lossPercentText(edge.lossRate))
    setPriority(edge.priority !== null ? String(edge.priority) : '')
    setConditionExpr(edge.conditionExpr ?? '')
    setCapacity(edge.capacity !== null ? String(edge.capacity) : '')
    setFailurePolicy(edge.failurePolicy)
    setDefaultRoute(edge.defaultRoute ?? false)
    setSplitKind(edge.splitKind ?? '')
    setSplitValue(edge.splitValue != null ? String(edge.splitValue) : '')
  }, [edge])

  if (!edge) return null
  const currentEdge = edge

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (savingRef.current) return
    setSaveError(null)
    const split = splitInput(splitKind, splitValue)
    if (sourceIsSplit && 'error' in split) {
      setSaveError(split.error)
      return
    }
    const loss = lossRateInput(lossRate)
    if ('error' in loss) {
      setSaveError(loss.error)
      return
    }
    // A connection's delay schedules the next step (docs/architecture/adr/ADR-010-connection-delay.md decision 8).
    if (delayTimeSec.trim() !== '' && !(Number(delayTimeSec) >= 0)) {
      setSaveError('Delay is 0 or more seconds.')
      return
    }
    savingRef.current = true
    setIsSaving(true)
    draftChangedRef.current = false
    try {
      await onSubmit({
      connectionId: currentEdge.id,
      connectionLabel: label.trim() || null,
      connectionType: connectionType.trim(),
      flowRate: flowRate !== '' ? Number(flowRate) : null,
      unit: unit.trim() || null,
      delayTimeSec: delayTimeSec !== '' ? Number(delayTimeSec) : null,
      delayBasis,
      lossRate: loss.lossRate,
      priority: priority !== '' ? Number(priority) : null,
      conditionExpr: conditionExpr.trim(),
      capacity: capacity !== '' ? Number(capacity) : null,
      clearCapacity: capacity === '',
      failurePolicy,
      ...(sourceIsExclusive ? { defaultRoute } : {}),
      ...(sourceIsSplit && !('error' in split) ? split : {}),
      })
    } catch (error) {
      if (edgeIdRef.current === currentEdge.id) {
        draftChangedRef.current = true
        setSaveError(errorMessage(error, 'Could not save connection.'))
      }
    } finally {
      savingRef.current = false
      setIsSaving(false)
    }
  }

  return (
    <div className="inspector">
      <h3 className="inspector__title">{currentEdge.label || 'Connection'}</h3>
      <dl className="inspector__fields">
        <dt>{t('From')}</dt>
        <dd style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>{currentEdge.fromProcessId}</dd>
        <dt>{t('To')}</dt>
        <dd style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>{currentEdge.toProcessId}</dd>
      </dl>

      <form onSubmit={handleSubmit} onChangeCapture={() => { draftChangedRef.current = true }}
        aria-busy={isSaving} style={{ display: 'grid', gap: '10px', marginTop: '16px' }}>
        <label style={{ display: 'grid', gap: '4px' }}>
          <span>{t('Label')}</span>
          <input
            ref={labelRef}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t('(none)')}
          />
        </label>

        <label style={{ display: 'grid', gap: '4px' }}>
          <span>{t('Connection Type')}</span>
          <select value={connectionType} onChange={(e) => setConnectionType(e.target.value)}>
            {CONNECTION_TYPE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <label style={{ display: 'grid', gap: '4px' }}>
            <span>{t('Flow Rate')}</span>
            <input
              type="number"
              step="0.01"
              value={flowRate}
              onChange={(e) => setFlowRate(e.target.value)}
              placeholder={t('optional')}
            />
          </label>
          <label style={{ display: 'grid', gap: '4px' }}>
            <span>{t('Unit')}</span>
            <input
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              placeholder={t('optional')}
            />
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
          <label style={{ display: 'grid', gap: '4px' }}>
            <span>{t('Delay (s)')}</span>
            <input
              type="number"
              step="0.1"
              value={delayTimeSec}
              onChange={(e) => setDelayTimeSec(e.target.value)}
              placeholder="0"
            />
          </label>
          <label style={{ display: 'grid', gap: '4px' }}>
            <span>{t('Loss %')}</span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={lossRate}
              onChange={(e) => setLossRate(e.target.value)}
              placeholder="0"
            />
          </label>
          <label style={{ display: 'grid', gap: '4px' }}>
            <span>{t('Priority')}</span>
            <input
              type="number"
              step="1"
              value={priority}
              onChange={(e) => setPriority(e.target.value)}
              placeholder="0"
            />
          </label>
        </div>

        <label style={{ display: 'grid', gap: '4px' }}>
          <span>{t('Delay counts')}</span>
          <select aria-label={t('Delay counts')} value={delayBasis} onChange={(e) => setDelayBasis(e.target.value as DelayBasis)}>
            <option value="elapsed">{t('All time')}</option>
            <option value="working">{t('Working time')}</option>
          </select>
          {delayBasis === 'working' && (
            <span className="inspector-hint">{t('In a production run, only the time its work order\'s equipment and crew work counts.')}</span>
          )}
        </label>

        <label style={{ display: 'grid', gap: '4px' }}>
          <span>{t('Condition expression')}</span>
          <input value={conditionExpr} onChange={(e) => setConditionExpr(e.target.value)}
            aria-invalid={conditionProblem(conditionReport) ? true : undefined} aria-describedby="connection-condition-check" />
          <ConditionCheckNote id="connection-condition-check" report={conditionReport} />
        </label>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <label style={{ display: 'grid', gap: '4px' }}>
            <span>{t('Capacity')}</span>
            <input type="number" min="0" step="0.01" value={capacity} onChange={(e) => setCapacity(e.target.value)} placeholder={t('optional')} />
          </label>
          <label style={{ display: 'grid', gap: '4px' }}>
            <span>{t('Failure policy (metadata)')}</span>
            <select value={failurePolicy} onChange={(e) => setFailurePolicy(e.target.value as 'stop' | 'skip' | 'retry')}>
              <option value="stop">{t('stop')}</option>
              <option value="skip">{t('skip')}</option>
              <option value="retry">{t('retry')}</option>
            </select>
          </label>
        </div>

        {sourceIsExclusive && (
          <div style={{ display: 'grid', gap: '4px' }}>
            <label>
              <input type="checkbox" checked={defaultRoute} onChange={(e) => setDefaultRoute(e.target.checked)} /> Default route
            </label>
            <span className="inspector-hint">
              This gateway tries its connections by priority, lowest first, and takes the first whose condition holds; the
              default route is taken when none holds. Keep one default at most.
            </span>
          </div>
        )}

        {sourceIsSplit && (
          <div style={{ display: 'grid', gap: '4px' }}>
            <label style={{ display: 'grid', gap: '4px' }}>
              <span>{t('Share')}</span>
              <select aria-label={t('Split share')} value={splitKind} onChange={(e) => setSplitKind(e.target.value as SplitKind | '')}>
                <option value="">{t('(none)')}</option>
                <option value="share">{t('Percent')}</option>
                <option value="fixed">{t('Fixed quantity')}</option>
                <option value="rest">{t('The rest')}</option>
              </select>
            </label>
            {(splitKind === 'share' || splitKind === 'fixed') && (
              <label style={{ display: 'grid', gap: '4px' }}>
                <span>{splitKind === 'share' ? 'Percent' : 'Quantity'}</span>
                <input aria-label={t('Split value')} type="number" min="0" step="any" value={splitValue}
                  onChange={(e) => setSplitValue(e.target.value)} />
              </label>
            )}
            <span className="inspector-hint">
              The Split divides what arrives: fixed quantities and percents of the whole go first, and the rest takes what is
              left. Without a rest, the percents must add up to 100.
            </span>
          </div>
        )}

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {saveError && <p role="alert" style={{ color: 'var(--danger)' }}>{saveError}</p>}
          <button type="submit" disabled={isSaving}>{t('Save Connection')}</button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void onDelete(currentEdge.id)}
            style={{ border: '1px solid var(--danger-border)', color: 'var(--danger)', background: 'var(--danger-bg)' }}
          >
            Delete Connection
          </button>
        </div>
      </form>
    </div>
  )
}
