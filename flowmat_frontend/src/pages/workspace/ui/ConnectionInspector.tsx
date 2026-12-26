import { useEffect, useMemo, useRef, useState } from 'react'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { keepEdits } from '../../../shared/lib/keepEdits'
import { forgetForm, formKey, formSaved, isChanged, keepForm, same, trackSaving, useUnsavedForms, type KeptForm } from '../model/unsavedForms'
import { UnsavedNotice } from './UnsavedNotice'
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
import { nameOf, t } from '../../../shared/i18n/t'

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

interface ConnectionForm {
  label: string
  connectionType: string
  flowRate: string
  unit: string
  delayTimeSec: string
  delayBasis: DelayBasis
  lossRate: string
  priority: string
  conditionExpr: string
  capacity: string
  failurePolicy: 'stop' | 'skip' | 'retry'
  defaultRoute: boolean
  splitKind: SplitKind | ''
  splitValue: string
}

function toConnectionForm(edge: CanvasEdgeViewModel | null): ConnectionForm {
  return {
    label: edge?.label ?? '',
    connectionType: edge?.connectionType ?? 'material',
    flowRate: edge?.flowRate ?? '',
    unit: edge?.unit ?? '',
    delayTimeSec: edge?.delayTimeSec != null ? String(edge.delayTimeSec) : '',
    delayBasis: edge?.delayBasis ?? 'elapsed',
    lossRate: lossPercentText(edge?.lossRate ?? null),
    priority: edge?.priority != null ? String(edge.priority) : '',
    conditionExpr: edge?.conditionExpr ?? '',
    capacity: edge?.capacity != null ? String(edge.capacity) : '',
    failurePolicy: edge?.failurePolicy ?? 'stop',
    defaultRoute: edge?.defaultRoute ?? false,
    splitKind: edge?.splitKind ?? '',
    splitValue: edge?.splitValue != null ? String(edge.splitValue) : '',
  }
}

/** Give it the connection's key: each connection has its own form, and what was typed for one waits for it. */
export function ConnectionInspector({
  edge, onSubmit, onDelete, focusLabel, sourceIsExclusive = false, sourceIsSplit = false, sourceSchema = null,
}: Props) {
  const labelRef = useRef<HTMLInputElement>(null)
  const savingRef = useRef(false)
  const [isSaving, setIsSaving] = useState(false)
  const key = formKey(edge?.id ?? '', 'connection')
  const kept = useUnsavedForms((state) => state.forms[key]) as KeptForm<ConnectionForm> | undefined
  const [cameBack, setCameBack] = useState(() => isChanged(kept))
  const saved = useMemo(() => toConnectionForm(edge), [edge])
  // What the person changed stays while the connection is saved again elsewhere; the rest follows what is saved.
  const form = kept ? keepEdits(kept.start, kept.form, saved) : saved
  const { label, connectionType, flowRate, unit, delayTimeSec, delayBasis, lossRate, priority, conditionExpr, capacity,
    failurePolicy, defaultRoute, splitKind, splitValue } = form
  const set = (patch: Partial<ConnectionForm>) => {
    const next = { ...form, ...patch }
    if (same(saved, next)) forgetForm(key)
    else keepForm(key, { start: saved, form: next })
  }
  const [saveError, setSaveError] = useState<string | null>(null)
  const conditionReport = useConditionCheck(conditionExpr, useMemo(() => declaredAttributes(sourceSchema), [sourceSchema]))

  useEffect(() => {
    if (focusLabel) setTimeout(() => labelRef.current?.focus(), 50)
  }, [focusLabel, edge?.id])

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
      setSaveError(t('Delay is 0 or more seconds.'))
      return
    }
    savingRef.current = true
    setIsSaving(true)
    if (kept) keepForm(key, { start: saved, form })
    try {
      await trackSaving(onSubmit({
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
      }))
      formSaved(key, form)
      setCameBack(false)
    } catch (error) {
      setSaveError(errorMessage(error, t('Could not save connection.')))
    } finally {
      savingRef.current = false
      setIsSaving(false)
    }
  }

  return (
    <div className="inspector">
      <h3 className="inspector__title">{currentEdge.label || t('Connection')}</h3>
      <dl className="inspector__fields">
        <dt>{t('From')}</dt>
        <dd className="ws-raw-id">{currentEdge.fromProcessId}</dd>
        <dt>{t('To')}</dt>
        <dd className="ws-raw-id">{currentEdge.toProcessId}</dd>
      </dl>

      <form onSubmit={handleSubmit} aria-busy={isSaving} className="ui-stack ui-detail">
        {cameBack && kept && <UnsavedNotice onDiscard={() => { forgetForm(key); setCameBack(false); setSaveError(null) }} />}
        <label className="ui-field">
          <span>{t('Label')}</span>
          <input
            ref={labelRef}
            value={label}
            onChange={(e) => set({ label: e.target.value })}
            placeholder={t('(none)')}
          />
        </label>

        <label className="ui-field">
          <span>{t('Connection Type')}</span>
          <select value={connectionType} onChange={(e) => set({ connectionType: e.target.value })}>
            {CONNECTION_TYPE_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {nameOf('connectionType', option)}
              </option>
            ))}
          </select>
        </label>

        <div className="ws-field-pair">
          <label className="ui-field">
            <span>{t('Flow Rate')}</span>
            <input
              type="number"
              step="0.01"
              value={flowRate}
              onChange={(e) => set({ flowRate: e.target.value })}
              placeholder={t('optional')}
            />
          </label>
          <label className="ui-field">
            <span>{t('Unit')}</span>
            <input
              value={unit}
              onChange={(e) => set({ unit: e.target.value })}
              placeholder={t('optional')}
            />
          </label>
        </div>

        <div className="ws-field-trio">
          <label className="ui-field">
            <span>{t('Delay (s)')}</span>
            <input
              type="number"
              step="0.1"
              value={delayTimeSec}
              onChange={(e) => set({ delayTimeSec: e.target.value })}
              placeholder="0"
            />
          </label>
          <label className="ui-field">
            <span>{t('Loss %')}</span>
            <input
              type="number"
              step="0.01"
              min="0"
              value={lossRate}
              onChange={(e) => set({ lossRate: e.target.value })}
              placeholder="0"
            />
          </label>
          <label className="ui-field">
            <span>{t('Priority')}</span>
            <input
              type="number"
              step="1"
              value={priority}
              onChange={(e) => set({ priority: e.target.value })}
              placeholder="0"
            />
          </label>
        </div>

        <label className="ui-field">
          <span>{t('Delay counts')}</span>
          <select aria-label={t('Delay counts')} value={delayBasis} onChange={(e) => set({ delayBasis: e.target.value as DelayBasis })}>
            <option value="elapsed">{t('All time')}</option>
            <option value="working">{t('Working time')}</option>
          </select>
          {delayBasis === 'working' && (
            <span className="inspector-hint">{t('In a production run, only the time its work order\'s equipment and crew work counts.')}</span>
          )}
        </label>

        <label className="ui-field">
          <span>{t('Condition expression')}</span>
          <input value={conditionExpr} onChange={(e) => set({ conditionExpr: e.target.value })}
            aria-invalid={conditionProblem(conditionReport) ? true : undefined} aria-describedby="connection-condition-check" />
          <ConditionCheckNote id="connection-condition-check" report={conditionReport} />
        </label>

        <div className="ws-field-pair">
          <label className="ui-field">
            <span>{t('Capacity')}</span>
            <input type="number" min="0" step="0.01" value={capacity} onChange={(e) => set({ capacity: e.target.value })} placeholder={t('optional')} />
          </label>
          <label className="ui-field">
            <span>{t('Failure policy (metadata)')}</span>
            <select value={failurePolicy} onChange={(e) => set({ failurePolicy: e.target.value as 'stop' | 'skip' | 'retry' })}>
              <option value="stop">{t('stop')}</option>
              <option value="skip">{t('skip')}</option>
              <option value="retry">{t('retry')}</option>
            </select>
          </label>
        </div>

        {sourceIsExclusive && (
          <div className="ui-field">
            <label>
              <input type="checkbox" checked={defaultRoute} onChange={(e) => set({ defaultRoute: e.target.checked })} /> {t('Default route')}
            </label>
            <span className="inspector-hint">
              {t('This gateway tries its connections by priority, lowest first, and takes the first whose condition holds; the default route is taken when none holds. Keep one default at most.')}
            </span>
          </div>
        )}

        {sourceIsSplit && (
          <div className="ui-field">
            <label className="ui-field">
              <span>{t('Share')}</span>
              <select aria-label={t('Split share')} value={splitKind} onChange={(e) => set({ splitKind: e.target.value as SplitKind | '' })}>
                <option value="">{t('(none)')}</option>
                <option value="share">{t('Percent')}</option>
                <option value="fixed">{t('Fixed quantity')}</option>
                <option value="rest">{t('The rest')}</option>
              </select>
            </label>
            {(splitKind === 'share' || splitKind === 'fixed') && (
              <label className="ui-field">
                <span>{splitKind === 'share' ? t('Percent') : t('Quantity')}</span>
                <input aria-label={t('Split value')} type="number" min="0" step="any" value={splitValue}
                  onChange={(e) => set({ splitValue: e.target.value })} />
              </label>
            )}
            <span className="inspector-hint">
              {t('The Split divides what arrives: fixed quantities and percents of the whole go first, and the rest takes what is left. Without a rest, the percents must add up to 100.')}
            </span>
          </div>
        )}

        <div className="ui-control-row">
          {saveError && <p role="alert" className="ui-danger">{saveError}</p>}
          <button type="submit" disabled={isSaving}>{t('Save Connection')}</button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void onDelete(currentEdge.id)}
            data-tone="danger"
          >
            {t('Delete Connection')}
          </button>
        </div>
      </form>
    </div>
  )
}
