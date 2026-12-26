import { dateLocale } from '../../../shared/lib/dateLocale'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { formatQty } from '../../../shared/lib/formatQty'
import type {
  DefectCreateRequest,
  DefectDto,
  InventoryDto,
  QualityInspectionCreateRequest,
  QualityInspectionDto,
} from '../../../shared/types/api'
import type { DefectResolution } from '../api/useQuality'
import type { InspectionStandardDto } from '../api/useInspectionStandards'
import { standardLabel, usableStandards } from '../model/standardModel'
import { nameOf, t } from '../../../shared/i18n/t'
import {
  EMPTY_DEFECT,
  EMPTY_INSPECTION,
  buildDefectRequest,
  buildInspectionRequest,
  buildResolution,
  describeMeasurement,
  measuredResult,
  scrapCandidates,
  type DefectDraft,
  type InspectionDraft,
  type InspectionTarget,
} from '../model/qualityModel'

/**
 * Lists and forms for inspections and defects (docs/domain/quality-inspection.md), shared by the run page and the LOT
 * page. They show and collect; the caller owns the queries and mutations.
 */

const RESULT_STYLE = {
  pass: { color: 'var(--success)', label: '✓ Pass' },
  fail: { color: 'var(--danger)', label: '✕ Fail' },
} as const

type Subject = { itemId: string | null; itemCode: string | null; lotNo: string | null }

export function InspectionList({
  inspections,
  subjectOf,
  onLogDefect,
}: {
  inspections: QualityInspectionDto[]
  subjectOf: (record: Subject) => string
  /** Offered on failed inspections when given. */
  onLogDefect?: (inspection: QualityInspectionDto) => void
}) {
  return (
    <ol aria-label={t('Inspections')} className="q-list">
      {inspections.map((item) => {
        const style = RESULT_STYLE[item.resultStatus] ?? RESULT_STYLE.fail
        const measurement = describeMeasurement(item, formatQty)
        return (
          <li key={item.inspectionId} aria-label={`Inspection ${item.inspectionType}`} className="q-card">
            <div className="ui-tile__head">
              <span>
                <strong style={{ color: style.color }}>
                  {t(style.label)}
                </strong>{' '}
                {item.inspectionType}
                {measurement ? `: ${measurement}` : ''}
              </span>
              {item.lotStatus === 'quarantined' && <span className="ui-warning">{t('LOT quarantined')}</span>}
            </div>
            <div>
              {subjectOf(item)}
              {item.runNumber ? ` · ${t('run {number}', { number: item.runNumber })}` : ''}
            </div>
            {item.note && <div>{item.note}</div>}
            <div className="ui-dim">
              {item.inspectedBy} · {new Date(item.inspectedAt).toLocaleString(dateLocale())}
            </div>
            {onLogDefect && item.resultStatus === 'fail' && (
              <button type="button" data-act="record" onClick={() => onLogDefect(item)}>
                {t('Log defect')}
              </button>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export function DefectList({
  defects,
  subjectOf,
  stock,
  onResolving,
  onResolve,
  resolving,
  ncrOf,
  gathered,
  onGather,
}: {
  defects: DefectDto[]
  subjectOf: (record: Subject) => string
  /** Stock records to offer scrapping from when a defect is resolved: at least those of that defect's item. */
  stock: InventoryDto[]
  /** Told which defect's resolving form opens, so that only its item's stock is read. */
  onResolving?: (defect: DefectDto) => void
  onResolve: (defect: DefectDto, resolution: DefectResolution) => Promise<unknown>
  resolving: boolean
  /** The NCR number to show on a defect a nonconformity holds (docs/domain/nonconformity.md). */
  ncrOf?: (defect: DefectDto) => string | null
  /** Defects ticked for a new nonconformity; with {@link onGather}, open defects no NCR holds get a tick box. */
  gathered?: string[]
  onGather?: (defect: DefectDto) => void
}) {
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  return (
    <ol aria-label={t('Defects')} className="q-list">
      {defects.map((item) => (
        <li key={item.defectLogId} aria-label={`Defect ${item.defectType}`} className="q-card">
          <div className="ui-tile__head">
            <span>
              <strong>{item.defectType}</strong> {formatQty(item.quantity)} {item.unit ?? ''} · {t(item.severity)}
            </span>
            <span className="ui-flex-row">
              {ncrOf?.(item) && <span aria-label={t('Nonconformity')} className="ui-strong">{ncrOf(item)}</span>}
              <span style={{ color: item.resolved ? 'var(--success)' : 'var(--warning)' }}>{item.resolved ? nameOf('defectStatus', 'Resolved') : nameOf('defectStatus', 'Open')}</span>
            </span>
          </div>
          <div>
            {subjectOf(item)}
            {item.runNumber ? ` · ${t('run {number}', { number: item.runNumber })}` : ''}
          </div>
          {item.reason && <div>{item.reason}</div>}
          <div className="ui-dim">
            {t('Logged by {name}', { name: item.loggedBy })} · {new Date(item.loggedAt).toLocaleString(dateLocale())}
            {item.resolved && item.resolvedAt && (
              <>
                <br />
                {t('Resolved by {name}', { name: item.resolvedBy ?? '' })} · {new Date(item.resolvedAt).toLocaleString(dateLocale())}: {item.actionTaken}
              </>
            )}
          </div>
          {!item.resolved && resolvingId !== item.defectLogId && (
            <button type="button" data-act="record" onClick={() => { setResolvingId(item.defectLogId); onResolving?.(item) }}>
              {t('Resolve')}
            </button>
          )}
          {onGather && !item.resolved && !ncrOf?.(item) && (
            <label className="q-gather">
              <input type="checkbox" checked={gathered?.includes(item.defectLogId) ?? false} onChange={() => onGather(item)} />
              {t('For a new NCR')}
            </label>
          )}
          {!item.resolved && resolvingId === item.defectLogId && (
            <ResolveDefectForm
              defect={item}
              candidates={scrapCandidates(item, stock)}
              pending={resolving}
              onSubmit={async (resolution) => {
                await onResolve(item, resolution)
                setResolvingId(null)
              }}
              onCancel={() => setResolvingId(null)}
            />
          )}
        </li>
      ))}
    </ol>
  )
}

/** What was done about a defect, optionally writing the defective stock off from one record in the same step. */
function ResolveDefectForm({
  defect,
  candidates,
  pending,
  onSubmit,
  onCancel,
}: {
  defect: DefectDto
  candidates: InventoryDto[]
  pending: boolean
  onSubmit: (resolution: DefectResolution) => Promise<void>
  onCancel: () => void
}) {
  const [actionTaken, setActionTaken] = useState('')
  const [scrapFrom, setScrapFrom] = useState('')
  const [scrapQuantity, setScrapQuantity] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const built = buildResolution({ actionTaken, scrapFrom, scrapQuantity })
    if (!built.ok) {
      setError(built.error)
      return
    }
    setError(null)
    try {
      await onSubmit(built.body)
    } catch {
      // The caller shows the server's answer.
    }
  }

  return (
    <form
      aria-label={`Resolve defect ${defect.defectType}`}
      onSubmit={(e) => void submit(e)}
      className="ui-stack--snug ui-follow--snug"
    >
      <label className="q-field">
        <span>{t('What was done *')}</span>
        <input value={actionTaken} maxLength={2000} onChange={(e) => setActionTaken(e.target.value)} />
      </label>
      {candidates.length > 0 && (
        <div className="q-scrap">
          <label className="q-field">
            <span>{t('Scrap from stock (optional)')}</span>
            <select value={scrapFrom} onChange={(e) => setScrapFrom(e.target.value)}>
              <option value="">{t('Nothing to scrap')}</option>
              {candidates.map((row) => (
                <option key={row.inventoryId} value={row.inventoryId}>
                  {row.location ?? t('no location')}
                  {row.lotNo ? ` · LOT ${row.lotNo}` : ''} · {t('{quantity} on hand', { quantity: formatQty(row.quantity) })}
                  {row.inventoryStatus === 'quarantined' ? ` · ${t('quarantined')}` : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="q-field">
            <span>{t('Quantity')}</span>
            <input inputMode="decimal" value={scrapQuantity} disabled={!scrapFrom} onChange={(e) => setScrapQuantity(e.target.value)} />
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="ui-danger ui-caption ui-flush">
          {error}
        </p>
      )}
      <div className="ui-tools">
        <button type="submit" disabled={pending} data-act="tiny">
          {pending ? t('Saving...') : scrapFrom ? t('Resolve and scrap') : t('Resolve')}
        </button>
        <button type="button" onClick={onCancel} data-act="tiny">
          {t('Cancel')}
        </button>
      </div>
    </form>
  )
}

interface FormProps<T> {
  targets: InspectionTarget[]
  targetLabel: (target: InspectionTarget) => string
  productionRunId: string | null
  pending: boolean
  onSubmit: (body: T) => Promise<unknown>
  onCancel: () => void
  /** Finds more targets than those given, which are then only some of them: what is chosen stays chosen while they change. */
  finder?: ReactNode
  /** Called once a save ends with the form as it was sent; a form changed while saving stays open with the new draft. */
  onDone?: () => void
}

/** The targets on offer with the chosen one among them, also when the ones found no longer hold it. */
function useKeptTarget(found: InspectionTarget[], key: string) {
  const kept = useRef<InspectionTarget | null>(null)
  const chosen = found.find((one) => one.key === key) ?? (kept.current?.key === key ? kept.current : null)
  kept.current = chosen
  return chosen && !found.includes(chosen) ? [chosen, ...found] : found
}

export function InspectionForm({
  targets: found,
  finder,
  targetLabel,
  productionRunId,
  pending,
  onSubmit,
  onCancel,
  onDone,
  standards,
}: FormProps<Omit<QualityInspectionCreateRequest, 'projectId'>> & {
  /** The project's inspection standards; those of the inspected item can be followed (docs/domain/inspection-standard.md). */
  standards?: InspectionStandardDto[]
}) {
  const [draft, setDraft] = useState<InspectionDraft>({
    ...EMPTY_INSPECTION,
    // Among targets that are only some of them, the first is no guess to make for the inspector.
    targetKey: finder && found.length > 1 ? '' : found[0]?.key ?? '',
  })
  const targets = useKeptTarget(found, draft.targetKey)
  const [error, setError] = useState<string | null>(null)
  const [savedNote, setSavedNote] = useState(false)
  // The draft as last rendered, so a save that ends can tell whether anything was typed while it waited.
  const latestDraft = useRef(draft)
  latestDraft.current = draft
  const measured = measuredResult(draft)
  const failed = (measured ?? draft.result) === 'fail'
  const target = targets.find((t) => t.key === draft.targetKey)
  const offered = usableStandards(standards ?? [], target?.itemId)
  const followed = offered.find((one) => one.standardId === draft.standardId)

  // Following a standard fills in its check, limits and unit, which the server then insists on.
  function follow(standardId: string) {
    const standard = offered.find((one) => one.standardId === standardId)
    setDraft(standard
      ? {
          ...draft,
          standardId,
          inspectionType: standard.inspectionType,
          standardMin: standard.standardMin === null ? '' : String(standard.standardMin),
          standardMax: standard.standardMax === null ? '' : String(standard.standardMax),
          unit: standard.unit ?? '',
        }
      : { ...draft, standardId: '' })
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    // The box only counts while the result is a failure; it stays ticked underneath if the result changes.
    const result = buildInspectionRequest({ ...draft, quarantineLot: draft.quarantineLot && failed }, targets, productionRunId)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError(null)
    setSavedNote(false)
    const submitted = draft
    try {
      await onSubmit(result.body)
    } catch {
      // The caller shows the server's answer.
      return
    }
    // What was typed while this saved is the next inspection: keep it open instead of closing over it.
    if (latestDraft.current === submitted) onDone?.()
    else setSavedNote(true)
  }

  return (
    <form aria-label={t('Record inspection')} onSubmit={(e) => void submit(e)} className="ui-grid ui-small ui-subsection">
      {(targets.length > 1 || finder) && (
        <label className="q-field">
          <span>{t('What was inspected')}</span>
          <select value={draft.targetKey} onChange={(e) => setDraft({ ...draft, targetKey: e.target.value, quarantineLot: false, standardId: '' })}>
            {finder && <option value="">{t('Choose...')}</option>}
            {targets.map((t) => (
              <option key={t.key} value={t.key}>
                {targetLabel(t)}
              </option>
            ))}
          </select>
        </label>
      )}
      {finder}
      {offered.length > 0 && (
        <label className="q-field">
          <span>{t('Standard')}</span>
          <select value={draft.standardId ?? ''} onChange={(e) => follow(e.target.value)}>
            <option value="">{t('(none, type the check)')}</option>
            {offered.map((one) => (
              <option key={one.standardId} value={one.standardId}>
                {standardLabel(one)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="q-field">
        <span>{t('Check *')}</span>
        <input
          value={draft.inspectionType}
          maxLength={50}
          readOnly={Boolean(followed)}
          placeholder={t('Moisture, Visual, Weight...')}
          onChange={(e) => setDraft({ ...draft, inspectionType: e.target.value })}
        />
      </label>
      <div className="q-measures">
        {(
          [
            [t('Measured'), 'measuredValue'],
            [t('Min'), 'standardMin'],
            [t('Max'), 'standardMax'],
          ] as const
        ).map(([label, key]) => (
          <label key={key} className="q-field">
            <span>{label}</span>
            <input
              inputMode="decimal"
              value={draft[key]}
              readOnly={Boolean(followed) && key !== 'measuredValue'}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
            />
          </label>
        ))}
        <label className="q-field">
          <span>{t('Unit')}</span>
          <input value={draft.unit} maxLength={20} readOnly={Boolean(followed?.unit)} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} />
        </label>
      </div>
      {measured ? (
        <p className="ui-flush" style={{ color: RESULT_STYLE[measured].color }}>{t('Result from the measurement: {result}', { result: t(RESULT_STYLE[measured].label) })}</p>
      ) : (
        <label className="q-field">
          <span>{t('Result *')}</span>
          <select value={draft.result} onChange={(e) => setDraft({ ...draft, result: e.target.value as InspectionDraft['result'] })}>
            <option value="">{t('Choose...')}</option>
            <option value="pass">{nameOf('checkResult', 'Pass')}</option>
            <option value="fail">{nameOf('checkResult', 'Fail')}</option>
          </select>
        </label>
      )}
      <label className="q-field">
        <span>{t('Note')}</span>
        <input value={draft.note} maxLength={2000} onChange={(e) => setDraft({ ...draft, note: e.target.value })} />
      </label>
      {target?.lotId && (
        <label className="ui-choice">
          <input
            type="checkbox"
            checked={draft.quarantineLot && failed}
            disabled={!failed}
            onChange={(e) => setDraft({ ...draft, quarantineLot: e.target.checked })}
          />
          {t('Quarantine this LOT (failed inspections only)')}
        </label>
      )}
      {error && (
        <p role="alert" className="ui-danger ui-caption ui-flush">
          {error}
        </p>
      )}
      {savedNote && (
        <p role="status" className="ui-success ui-caption ui-flush">
          {t('Saved. What you typed while it saved is kept here as the next inspection.')}
        </p>
      )}
      <div className="ui-flex-row">
        <button type="submit" disabled={pending}>
          {pending ? t('Saving...') : t('Save inspection')}
        </button>
        <button type="button" onClick={onCancel}>
          {t('Cancel')}
        </button>
      </div>
    </form>
  )
}

export function DefectForm({
  targets: found,
  finder,
  targetLabel,
  productionRunId,
  fromInspection,
  pending,
  onSubmit,
  onCancel,
}: FormProps<Omit<DefectCreateRequest, 'projectId'>> & {
  /** The failed inspection the defect comes from; run, LOT and item are then taken from it. */
  fromInspection: { inspectionId: string; label: string } | null
}) {
  const [draft, setDraft] = useState<DefectDraft>({
    ...EMPTY_DEFECT,
    inspectionId: fromInspection?.inspectionId ?? null,
    targetKey: found.length === 1 ? found[0].key : '',
  })
  const targets = useKeptTarget(found, draft.targetKey)
  const [error, setError] = useState<string | null>(null)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const result = buildDefectRequest(draft, targets, productionRunId)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError(null)
    try {
      await onSubmit(result.body)
    } catch {
      // The caller shows the server's answer.
    }
  }

  return (
    <form aria-label={t('Log defect')} onSubmit={(e) => void submit(e)} className="ui-grid ui-small ui-subsection">
      {draft.inspectionId && fromInspection ? (
        <p className="ui-flush">
          {t('Found by {inspection}', { inspection: fromInspection.label })}{' '}
          <button type="button" data-act="tiny" onClick={() => setDraft({ ...draft, inspectionId: null })}>
            {t('Pick another target')}
          </button>
        </p>
      ) : (
        (targets.length > 1 || finder) && <>
          <label className="q-field">
            <span>{t('Where was it found')}</span>
            <select value={draft.targetKey} onChange={(e) => setDraft({ ...draft, targetKey: e.target.value })}>
              <option value="">{t('Choose...')}</option>
              {targets.map((t) => (
                <option key={t.key} value={t.key}>
                  {targetLabel(t)}
                </option>
              ))}
            </select>
          </label>
          {finder}
        </>
      )}
      <div className="ui-limit-fields">
        <label className="q-field">
          <span>{t('Defect *')}</span>
          <input value={draft.defectType} maxLength={50} onChange={(e) => setDraft({ ...draft, defectType: e.target.value })} />
        </label>
        <label className="q-field">
          <span>{t('Quantity *')}</span>
          <input inputMode="decimal" value={draft.quantity} onChange={(e) => setDraft({ ...draft, quantity: e.target.value })} />
        </label>
        <label className="q-field">
          <span>{t('Severity')}</span>
          <select value={draft.severity} onChange={(e) => setDraft({ ...draft, severity: e.target.value as DefectDraft['severity'] })}>
            <option value="minor">{t('minor')}</option>
            <option value="major">{t('major')}</option>
            <option value="critical">{t('critical')}</option>
          </select>
        </label>
      </div>
      <label className="q-field">
        <span>{t('Reason')}</span>
        <input value={draft.reason} maxLength={2000} onChange={(e) => setDraft({ ...draft, reason: e.target.value })} />
      </label>
      {error && (
        <p role="alert" className="ui-danger ui-caption ui-flush">
          {error}
        </p>
      )}
      <div className="ui-flex-row">
        <button type="submit" disabled={pending}>
          {pending ? t('Saving...') : t('Save defect')}
        </button>
        <button type="button" onClick={onCancel}>
          {t('Cancel')}
        </button>
      </div>
    </form>
  )
}
