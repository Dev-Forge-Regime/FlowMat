import { useState } from 'react'
import {
  fetchAccountingExport,
  useAccountingProfileQuery,
  useSaveAccountingProfile,
  type AccountCodes,
  type AccountingProfileDto,
} from '../../../entities/billing/api/useBilling'
import { t } from '../../../shared/i18n/t'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { ACCOUNTS, codesOf, typedOver, type ChangedCode, type TypedCodes } from '../model/accountCodes'

/**
 * The journal export for an accounting program (docs/architecture/adr/ADR-061-accounting-export.md): the period's invoices and
 * payments as balanced lines on the company's own account codes. FlowMat keeps no general ledger.
 */
export function AccountingExport({ projectId }: { projectId: string }) {
  const query = useAccountingProfileQuery(projectId)
  const today = localToday(new Date())
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function download() {
    setError(null)
    setBusy(true)
    try {
      const csv = await fetchAccountingExport(projectId, from, to)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
      link.download = `journal-${from}-${to}.csv`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  return <section aria-label={t('Accounting export')} className="ui-grid">
    <h2 className="ui-flush">{t('Accounting export')}</h2>
    <p className="inspector-hint ui-flush">{t('The period\'s invoices, money in and money out as journal lines for your accounting program, on your account codes.')}</p>
    {query.data && <AccountCodesForm key={projectId} projectId={projectId} saved={query.data}
      readAgain={async () => (await query.refetch({ throwOnError: true })).data} />}
    <div className="ui-toolbar-end">
      <label>{t('From date')}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>{t('To date')}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <button type="button" disabled={busy || !from || !to} onClick={() => void download()}>{t('Download journal CSV')}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>
}

/** Typed codes stay until they are saved, whatever is read meanwhile, and are saved from the version they were typed over. */
function AccountCodesForm({ projectId, saved, readAgain }: {
  projectId: string; saved: AccountingProfileDto; readAgain: () => Promise<AccountingProfileDto | undefined>
}) {
  const save = useSaveAccountingProfile(projectId)
  const [typed, setTyped] = useState<TypedCodes | null>(null)
  const [changed, setChanged] = useState<ChangedCode[] | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const over = typed?.over ?? saved
  const codes = typed?.codes ?? codesOf(saved)

  function submit(sent: AccountCodes) {
    setChanged(null)
    setReadError(null)
    save.mutate({ codes: sent, expectedVersion: over.version }, {
      // What was typed while it was being saved stays, over what is saved now.
      onSuccess: (now) => setTyped((current) => current === typed || !current ? null : { over: now, codes: current.codes }),
    })
  }

  async function read() {
    setReadError(null)
    try {
      const newest = await readAgain()
      if (!newest) return
      const merged = typedOver({ over, codes }, newest)
      setTyped(merged.typed)
      setChanged(merged.changed)
      save.reset()
    } catch (failure) {
      setReadError(errorMessage(failure))
    }
  }

  return <details>
    <summary>{t('Account codes')}</summary>
    <form aria-label={t('Account codes')} className="ui-code-grid" onSubmit={(event) => { event.preventDefault(); submit(codes) }}>
      {ACCOUNTS.map(({ field, label }) => <label key={field} className="ui-field ui-field--snug">{label}
        <input value={codes[field] ?? ''} maxLength={20}
          onChange={(event) => setTyped({ over, codes: { ...codes, [field]: event.target.value } })} /></label>)}
      {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
      {save.isError && errorStatus(save.error) === 409
        && <button type="button" data-align="start" onClick={() => void read()}>{t('Read it again')}</button>}
      {readError && <p role="alert">{readError}</p>}
      {changed && <p role="status">{changed.length === 0 ? t('Read again. What you typed is still here.')
        : t('Changed meanwhile: {codes}. What you typed is still here; check it and save again.',
          { codes: changed.map((one) => `${one.label} ${one.from} → ${one.to}`).join(', ') })}</p>}
      {save.isSuccess && !typed && <p role="status">{t('Saved.')}</p>}
      <button type="submit" disabled={save.isPending}>{t('Save account codes')}</button>
    </form>
  </details>
}
