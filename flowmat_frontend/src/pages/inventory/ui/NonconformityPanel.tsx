import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useProjectTimeZone } from '../../../entities/project/api/useProjectTimeZone'
import { useMatchingPurchaseOrdersQuery } from '../../../entities/purchasing/api/usePurchaseOrders'
import { useDefectsQuery } from '../../../entities/quality/api/useQuality'
import {
  useNonconformityMutations,
  useNonconformityPages,
  useNonconformityQuery,
  type NcrActionType,
  type NcrDisposition,
  type NcrStatus,
  type NcrVerification,
  type NonconformityDto,
} from '../../../entities/quality/api/useNonconformities'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { DefectSeverity } from '../../../shared/types/api'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { zoneDay } from '../model/bomModel'
import { lotOrigins, ncrReturnText, ncrReturns, originOrders, originSuppliers } from '../model/purchaseOrderModel'
import {
  ACTION_TYPES,
  ACTION_TYPE_LABELS,
  CHECK_AFTER_DAYS,
  DISPOSITIONS,
  DISPOSITION_LABELS,
  EMPTY_ACTION_FORM,
  EMPTY_NCR_FORM,
  actionPayload,
  actionProgress,
  addDays,
  checkDate,
  checkDueText,
  closeBlockers,
  followUpForm,
  ncrPayload,
  subjectText,
  verificationPayload,
} from '../model/nonconformityModel'
import { t, nameOf } from '../../../shared/i18n/t'

const STATUS_FILTERS: { value: NcrStatus | ''; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: '', label: 'All' },
  { value: 'closed', label: 'Closed' },
  { value: 'cancelled', label: 'Cancelled' },
]

/**
 * Nonconformity reports (docs/domain/nonconformity.md): raise one from open defects, record the root cause and what
 * happens to the product, track corrective actions, and close it once they are done.
 */
export function NonconformityPanel({ projectId }: { projectId: string }) {
  const [status, setStatus] = useState<NcrStatus | ''>('open')
  const search = useSearchText()
  const listQuery = useNonconformityPages(projectId, { status, q: search.text })
  const openDefectsQuery = useDefectsQuery(projectId, {}, true)
  const { create } = useNonconformityMutations(projectId)
  const [raising, setRaising] = useState(false)
  const [form, setForm] = useState(EMPTY_NCR_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const ncrs = listQuery.data?.pages.flatMap((page) => page.items) ?? []
  // Read by itself, so that it stays open whatever is looked for next.
  const selected = useNonconformityQuery(projectId, selectedId, ncrs.find((ncr) => ncr.nonconformityId === selectedId)).data ?? null
  const raiseError = formError ?? (create.isError ? errorMessage(create.error) : null)

  function raise(event: FormEvent) {
    event.preventDefault()
    const payload = ncrPayload(form)
    setFormError(payload.error)
    if (!payload.input) return
    create.mutate(payload.input, {
      onSuccess: (ncr) => {
        setRaising(false)
        setForm(EMPTY_NCR_FORM)
        setStatus('open')
        search.clear()
        setSelectedId(ncr.nonconformityId)
      },
    })
  }

  return (
    <section aria-label={t('Nonconformities')} className="ui-mt24">
      <h3 className="ui-heading--tight">{t('Nonconformities')}</h3>
      <p className="inspector-hint ui-mt0">
        {t('Gather defects into a report, find the root cause, decide what happens to the product and track the actions until it can be closed.')}
      </p>
      <div className="ui-wrap-row ui-mb2 ui-caption">
        <select aria-label={t('Nonconformity status')} value={status} onChange={(event) => setStatus(event.target.value as NcrStatus | '')}>
          {STATUS_FILTERS.map((filter) => <option key={filter.label} value={filter.value}>{filter.value ? nameOf('ncrStatus', filter.value) : t(filter.label)}</option>)}
        </select>
        <SearchBox label={t('Search nonconformities')} placeholder={t('number, title, LOT or item')} search={search} />
        {!raising && <button type="button" onClick={() => { setRaising(true); create.reset() }}>{t('Raise nonconformity')}</button>}
      </div>
      {raising && (
        <form aria-label={t('Raise nonconformity')} onSubmit={raise} className="ui-form ui-form--spaced ui-small">
          {form.followUp && (
            <p className="inspector-hint ui-flush">
              {t('Follow-up to {ncr}', { ncr: form.followUp.ncrNo })}{form.followUp.about ? `, ${t('about {subject}', { subject: form.followUp.about })}` : ''}.
            </p>
          )}
          <label className="ui-field">{t('Title *')}
            <input value={form.title} maxLength={200} onChange={(event) => setForm({ ...form, title: event.target.value })} />
          </label>
          <label className="ui-field">{t('Severity')}
            <select value={form.severity} onChange={(event) => setForm({ ...form, severity: event.target.value as DefectSeverity | '' })}>
              <option value="">{t('From the defects')}</option>
              <option value="minor">{t('Minor')}</option>
              <option value="major">{t('Major')}</option>
              <option value="critical">{t('Critical')}</option>
            </select>
          </label>
          <label className="ui-field">{t('Description')}
            <textarea rows={2} value={form.description} maxLength={2000}
              onChange={(event) => setForm({ ...form, description: event.target.value })} />
          </label>
          <fieldset className="ui-fieldset">
            <legend className="ui-caption">{t('Open defects to gather')}</legend>
            {(openDefectsQuery.data ?? []).length === 0 && <span className="inspector-hint">{t('No open defects.')}</span>}
            {(openDefectsQuery.data ?? []).map((defect) => (
              <label key={defect.defectLogId} className="ui-inline">
                <input
                  type="checkbox"
                  checked={form.defectLogIds.includes(defect.defectLogId)}
                  onChange={(event) => setForm({
                    ...form,
                    defectLogIds: event.target.checked
                      ? [...form.defectLogIds, defect.defectLogId]
                      : form.defectLogIds.filter((id) => id !== defect.defectLogId),
                  })}
                />
                {defect.defectType} · {t(defect.severity)} · {formatQty(defect.quantity)} {defect.itemCode ?? ''}{defect.lotNo ? ` · LOT ${defect.lotNo}` : ''}
              </label>
            ))}
          </fieldset>
          {raiseError && <p role="alert" className="ui-danger ui-flush">{raiseError}</p>}
          <div className="ui-flex-row">
            <button type="submit" disabled={create.isPending}>{create.isPending ? t('Saving...') : t('Raise')}</button>
            <button type="button" onClick={() => { setRaising(false); setFormError(null) }}>{t('Cancel')}</button>
          </div>
        </form>
      )}
      {listQuery.isError && <p role="alert">{errorMessage(listQuery.error)}</p>}
      {listQuery.isSuccess && ncrs.length === 0 && <p className="inspector-hint">{search.text ? t('No nonconformities match.') : status ? t('No nonconformities {status}.', { status: nameOf('ncrStatus', status) }) : `${t('No nonconformities')}.`}</p>}
      {ncrs.length > 0 && (
        <table aria-label={t('Nonconformity list')} data-width="full" data-gap="below">
          <thead><tr><th>{t('No.')}</th><th>{t('Title')}</th><th>{t('Severity')}</th><th>{t('About')}</th><th>{t('Actions')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
          <tbody>{ncrs.map((ncr) => (
            <tr key={ncr.nonconformityId} style={{ fontWeight: ncr.nonconformityId === selectedId ? 600 : undefined }}>
              <td>{ncr.ncrNo}</td>
              <td>{ncr.title}</td>
              <td>{t(ncr.severity)}</td>
              <td>{subjectText(ncr) || '-'}</td>
              <td>
                {actionProgress(ncr)}
                {ncr.overdueActions > 0 && <span className="ui-danger"> · {t('{count} overdue', { count: ncr.overdueActions })}</span>}
              </td>
              <td>
                {nameOf('ncrStatus', ncr.status)}
                {ncr.status === 'closed' && !ncr.verificationResult && (checkDueText(ncr)
                  ? <span className={ncr.verificationOverdue ? undefined : 'inspector-hint'}
                    style={{ color: ncr.verificationOverdue ? 'var(--danger)' : undefined }}> · {checkDueText(ncr)}</span>
                  : <span className="inspector-hint"> {t('· not checked')}</span>)}
                {ncr.verificationResult === 'not_effective' && <span className="ui-danger"> {t('· not effective')}</span>}
              </td>
              <td><button type="button" onClick={() => setSelectedId(ncr.nonconformityId === selectedId ? null : ncr.nonconformityId)}>
                {ncr.nonconformityId === selectedId ? t('Hide') : t('Open')}
              </button></td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <MoreRows query={listQuery} shown={ncrs.length} />
      {selected && <NonconformityDetail key={selected.nonconformityId} projectId={projectId} ncr={selected}
        onFollowUp={(ncr) => {
          create.reset()
          setFormError(null)
          setForm(followUpForm(ncr))
          setRaising(true)
        }} />}
    </section>
  )
}

function NonconformityDetail({ projectId, ncr, onFollowUp }: {
  projectId: string
  ncr: NonconformityDto
  /** Raise a new nonconformity for what this one's actions did not fix. */
  onFollowUp: (ncr: NonconformityDto) => void
}) {
  const { update, addAction, finishAction, close, cancel, verify, setVerificationDue } = useNonconformityMutations(projectId)
  const today = zoneDay(useProjectTimeZone(projectId).query.data?.timeZone)
  // Returned to the supplier: the purchase orders the LOT came on say who that is (docs/domain/purchasing.md PO13).
  const lot = ncr.lotNo && ncr.itemId ? { lotNo: ncr.lotNo, itemId: ncr.itemId } : null
  const broughtBy = useMatchingPurchaseOrdersQuery(projectId, lot).data ?? []
  const origins = lot ? lotOrigins(broughtBy, lot) : []
  const supplier = originSuppliers(origins)
  // It goes back from the order it came on (PO26, PO37).
  const backFrom = originOrders(origins, broughtBy)
  // What went back naming this NCR (PO43).
  const sentBack = ncrReturns(useMatchingPurchaseOrdersQuery(projectId, { nonconformityId: ncr.nonconformityId }).data ?? [], ncr.nonconformityId)
  // Null until changed: the suggested day follows the project's today once its time zone is known.
  const [checkBy, setCheckBy] = useState<string | null>(null)
  const closeCheckBy = checkBy ?? addDays(today, CHECK_AFTER_DAYS)
  const [dueDraft, setDueDraft] = useState(ncr.verificationDueDate ?? '')
  const [checkDateError, setCheckDateError] = useState<string | null>(null)
  const [verification, setVerification] = useState<NcrVerification | ''>('')
  const [verificationNote, setVerificationNote] = useState('')
  const [verificationError, setVerificationError] = useState<string | null>(null)
  const [rootCause, setRootCause] = useState(ncr.rootCause ?? '')
  const [disposition, setDisposition] = useState<NcrDisposition>(ncr.disposition)
  const [actionForm, setActionForm] = useState(EMPTY_ACTION_FORM)
  const [actionError, setActionError] = useState<string | null>(null)
  const [finishing, setFinishing] = useState<{ actionId: string; done: boolean } | null>(null)
  const [finishNote, setFinishNote] = useState('')
  const [closeNote, setCloseNote] = useState('')
  const open = ncr.status === 'open'
  const blockers = closeBlockers(ncr)
  const failure = [update, addAction, finishAction, close, cancel, verify, setVerificationDue].find((mutation) => mutation.isError)

  function closeWithCheckDate() {
    const checked = checkDate(closeCheckBy, today)
    setCheckDateError(checked.error)
    if (!checked.error) close.mutate({ id: ncr.nonconformityId, note: closeNote, verificationDueDate: checked.day })
  }

  function saveCheckDate(event: FormEvent) {
    event.preventDefault()
    const checked = checkDate(dueDraft, today)
    setCheckDateError(checked.error)
    if (!checked.error) setVerificationDue.mutate({ id: ncr.nonconformityId, verificationDueDate: checked.day })
  }

  function saveVerification(event: FormEvent) {
    event.preventDefault()
    const payload = verificationPayload(verification, verificationNote)
    setVerificationError(payload.error)
    if (payload.input) verify.mutate({ id: ncr.nonconformityId, ...payload.input })
  }

  function saveAction(event: FormEvent) {
    event.preventDefault()
    const payload = actionPayload(actionForm)
    setActionError(payload.error)
    if (payload.input) addAction.mutate({ id: ncr.nonconformityId, input: payload.input }, { onSuccess: () => setActionForm(EMPTY_ACTION_FORM) })
  }

  function saveFinish(event: FormEvent) {
    event.preventDefault()
    if (!finishing) return
    finishAction.mutate(
      { id: ncr.nonconformityId, actionId: finishing.actionId, done: finishing.done, note: finishNote },
      { onSuccess: () => { setFinishing(null); setFinishNote('') } },
    )
  }

  return (
    <article aria-label={t('Nonconformity {ncrNo}', { ncrNo: ncr.ncrNo })} className="ui-record">
      <h4 className="ui-mb4">{ncr.ncrNo} · {ncr.title} <span className="inspector-hint">({nameOf('ncrStatus', ncr.status)})</span></h4>
      <p className="inspector-hint ui-para">
        {t(ncr.severity)}{subjectText(ncr) ? ` · ${subjectText(ncr)}` : ''} · {t('raised by {name}', { name: ncr.raisedBy })} {new Date(ncr.raisedAt).toLocaleString(dateLocale())}
        {ncr.closedAt && ` · ${t('{status} by {name}', { status: nameOf('ncrStatus', ncr.status), name: ncr.closedBy ?? '' })} ${new Date(ncr.closedAt).toLocaleString(dateLocale())}`}
      </p>
      {ncr.description && <p className="ui-para">{ncr.description}</p>}
      {ncr.closureNote && <p className="ui-para">{t('Note: {note}', { note: ncr.closureNote })}</p>}
      {ncr.status === 'closed' && (ncr.verificationResult ? (
        <section aria-label={t('Effectiveness')} className="ui-para">
          <strong style={{ color: ncr.verificationResult === 'effective' ? 'var(--success)' : 'var(--danger)' }}>
            {ncr.verificationResult === 'effective' ? t('The actions worked') : t('The actions did not work')}
          </strong>
          <span className="inspector-hint">
            {' '}· {t('checked by {name}', { name: ncr.verifiedBy ?? '' })}{ncr.verifiedAt ? ` ${new Date(ncr.verifiedAt).toLocaleString(dateLocale())}` : ''}
          </span>
          {ncr.verificationNote && <div>{ncr.verificationNote}</div>}
          {ncr.verificationResult === 'not_effective' && (
            <button type="button" data-act="top" onClick={() => onFollowUp(ncr)}>{t('Raise a follow-up')}</button>
          )}
        </section>
      ) : (<>
        <form aria-label={t('Check date')} onSubmit={saveCheckDate} className="ui-wrap-row ui-para">
          <span style={{ color: ncr.verificationOverdue ? 'var(--danger)' : undefined }}>
            {!ncr.verificationDueDate ? t('No check date')
              : ncr.verificationOverdue ? t('The check was due {verificationDueDate}', { verificationDueDate: ncr.verificationDueDate }) : t('Check by {verificationDueDate}', { verificationDueDate: ncr.verificationDueDate })}
          </span>
          <input type="date" aria-label={t('New check date')} value={dueDraft} onChange={(event) => setDueDraft(event.target.value)} />
          <button type="submit" disabled={setVerificationDue.isPending || dueDraft === (ncr.verificationDueDate ?? '')}>
            {dueDraft ? t('Save check date') : t('Clear check date')}
          </button>
          {checkDateError && <p role="alert" className="ui-danger ui-flush ui-hint--full">{checkDateError}</p>}
        </form>
        <form aria-label={t('Check the actions')} onSubmit={saveVerification} className="ui-wrap-row ui-para">
          <span>{t('Did the actions work?')}</span>
          <label><input type="radio" name={`verify-${ncr.nonconformityId}`} checked={verification === 'effective'}
            onChange={() => setVerification('effective')} /> {t('Yes')}</label>
          <label><input type="radio" name={`verify-${ncr.nonconformityId}`} checked={verification === 'not_effective'}
            onChange={() => setVerification('not_effective')} /> {t('No')}</label>
          <input aria-label={t('What was checked')} value={verificationNote} maxLength={1000} data-width="note"
            placeholder={t('What was checked, or what still goes wrong')} onChange={(event) => setVerificationNote(event.target.value)} />
          <button type="submit" disabled={verify.isPending}>{verify.isPending ? t('Saving...') : t('Record check')}</button>
          {verificationError && <p role="alert" className="ui-danger ui-flush ui-hint--full">{verificationError}</p>}
        </form>
      </>))}

      {ncr.defects.length > 0 && (
        <ul aria-label={t('Gathered defects')} className="ui-list ui-para">
          {ncr.defects.map((defect) => (
            <li key={defect.defectLogId}>
              {defect.defectType} · {t(defect.severity)} · {formatQty(defect.quantity)} {defect.itemCode ?? ''}
              {defect.lotNo ? ` · LOT ${defect.lotNo}` : ''}{defect.resolved ? ' ' + t('· resolved') : ''}
            </li>
          ))}
        </ul>
      )}

      <div className="ui-form ui-mb2">
        <label className="ui-field">{t('Root cause')}
          <textarea rows={2} value={rootCause} maxLength={2000} disabled={!open} onChange={(event) => setRootCause(event.target.value)} />
        </label>
        <label className="ui-field">{t('Disposition')}
          <select value={disposition} disabled={!open} onChange={(event) => setDisposition(event.target.value as NcrDisposition)}>
            {DISPOSITIONS.map((value) => <option key={value} value={value}>{t(DISPOSITION_LABELS[value])}</option>)}
          </select>
        </label>
        {disposition === 'return_to_supplier' && (
          <p role="note" aria-label={t('Supplier')} className="inspector-hint ui-flush">
            {supplier ? t('LOT {lotNo} came from {supplier}.', { lotNo: ncr.lotNo ?? '', supplier }) : t('No purchase order brought this in; name the supplier in an action.')}
          </p>
        )}
        {disposition === 'return_to_supplier' && backFrom.length > 0 && (
          <p className="inspector-hint ui-flush">
            {t('Send it back from')}{' '}
            {backFrom.map((one, index) => <span key={one.purchaseOrderId}>
              {index > 0 ? ', ' : ''}
              <Link to={`/projects/${encodeURIComponent(projectId)}/inventory?tab=purchasing&order=${encodeURIComponent(one.purchaseOrderId)}&ncr=${encodeURIComponent(ncr.nonconformityId)}`}>
                {one.orderNumber}
              </Link>
            </span>)}
          </p>
        )}
        {sentBack.length > 0 && <ul aria-label={t('Sent back')} className="ui-list ui-caption">
          {sentBack.map(({ order, back }) => <li key={back.returnId}>{ncrReturnText(order, back)}</li>)}
        </ul>}
        {open && (
          <div>
            <button type="button" disabled={update.isPending}
              onClick={() => update.mutate({ id: ncr.nonconformityId, input: { rootCause, disposition } })}>
              {update.isPending ? t('Saving...') : t('Save cause and disposition')}
            </button>
          </div>
        )}
      </div>

      <table aria-label={t('Corrective actions')} data-width="full" data-gap="below-tight">
        <thead><tr><th>#</th><th>{t('Kind')}</th><th>{t('Action')}</th><th>{t('Owner')}</th><th>{t('Due')}</th><th>{t('Status')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
        <tbody>
          {ncr.actions.length === 0 && <tr><td colSpan={7} className="inspector-hint">{t('No actions yet.')}</td></tr>}
          {ncr.actions.map((action) => (
            <tr key={action.correctiveActionId}>
              <td>{action.actionNo}</td>
              <td>{nameOf('ncrAction', action.actionType)}</td>
              <td>{action.description}{action.resultNote && <div className="inspector-hint">{action.resultNote}</div>}</td>
              <td>{action.ownerId ?? '-'}</td>
              <td style={{ color: action.overdue ? 'var(--danger)' : undefined }}>{action.dueDate ?? '-'}{action.overdue && ' ' + t('(overdue)')}</td>
              <td>{nameOf('ncrActionStatus', action.status)}</td>
              <td className="ui-nowrap">
                {open && action.status === 'open' && (
                  <>
                    <button type="button" onClick={() => { setFinishing({ actionId: action.correctiveActionId, done: true }); setFinishNote('') }}>{t('Done')}</button>{' '}
                    <button type="button" onClick={() => { setFinishing({ actionId: action.correctiveActionId, done: false }); setFinishNote('') }}>{t('Cancel')}</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {finishing && (
        <form aria-label={t('Finish action')} onSubmit={saveFinish} className="ui-wrap-row ui-mb2">
          <input aria-label={finishing.done ? t('What was done') : t('Why cancel')} value={finishNote} maxLength={1000} data-width="note-wide"
            placeholder={finishing.done ? t('What was done') : t('Why it is cancelled')} onChange={(event) => setFinishNote(event.target.value)} />
          <button type="submit" disabled={finishAction.isPending}>{finishing.done ? t('Mark done') : t('Cancel action')}</button>
          <button type="button" onClick={() => setFinishing(null)}>{t('Back')}</button>
        </form>
      )}

      {open && (
        <form aria-label={t('Add action')} onSubmit={saveAction} className="ui-action-form">
          <label className="ui-field">{t('Kind')}
            <select value={actionForm.actionType} onChange={(event) => setActionForm({ ...actionForm, actionType: event.target.value as NcrActionType })}>
              {ACTION_TYPES.map((type) => <option key={type} value={type}>{t(ACTION_TYPE_LABELS[type])}</option>)}
            </select>
          </label>
          <label className="ui-field">{t('Action')}
            <input value={actionForm.description} maxLength={1000} onChange={(event) => setActionForm({ ...actionForm, description: event.target.value })} />
          </label>
          <label className="ui-field">{t('Owner')}
            <input value={actionForm.ownerId} maxLength={50} placeholder={t('user id')} onChange={(event) => setActionForm({ ...actionForm, ownerId: event.target.value })} />
          </label>
          <label className="ui-field">{t('Due')}
            <input type="date" value={actionForm.dueDate} onChange={(event) => setActionForm({ ...actionForm, dueDate: event.target.value })} />
          </label>
          <button type="submit" disabled={addAction.isPending}>{t('Add action')}</button>
        </form>
      )}
      {actionError && <p role="alert" className="ui-danger ui-para">{actionError}</p>}

      {open && (
        <div className="ui-form">
          {blockers.length > 0 && (
            <ul aria-label={t('Before closing')} className="inspector-hint ui-list">
              {blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
            </ul>
          )}
          <input aria-label={t('Closing note')} value={closeNote} maxLength={1000} placeholder={t('How it was verified, or why it is cancelled')}
            onChange={(event) => setCloseNote(event.target.value)} />
          <label className="ui-wrap-row">{t('Check the actions by')}
            <input type="date" value={closeCheckBy} onChange={(event) => setCheckBy(event.target.value)} />
            <span className="inspector-hint">{t('Empty: no check date.')}</span>
          </label>
          {checkDateError && <p role="alert" className="ui-danger ui-flush">{checkDateError}</p>}
          <div className="ui-flex-row">
            <button type="button" disabled={blockers.length > 0 || close.isPending}
              onClick={closeWithCheckDate}>{t('Close nonconformity')}</button>
            <button type="button" disabled={!closeNote.trim() || cancel.isPending}
              onClick={() => cancel.mutate({ id: ncr.nonconformityId, note: closeNote })}>{t('Cancel nonconformity')}</button>
          </div>
        </div>
      )}
      {failure && <p role="alert" className="ui-danger ui-mb0">{errorMessage(failure.error)}</p>}
    </article>
  )
}
