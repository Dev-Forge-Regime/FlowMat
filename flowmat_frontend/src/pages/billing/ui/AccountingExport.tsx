import { useEffect, useState } from 'react'
import {
  fetchAccountingExport,
  useAccountingProfileQuery,
  useSaveAccountingProfile,
  type AccountCodes,
} from '../../../entities/billing/api/useBilling'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'

const ACCOUNTS: { field: keyof AccountCodes; label: string }[] = [
  { field: 'receivableAccount', label: '외상매출금' },
  { field: 'revenueAccount', label: '매출' },
  { field: 'outputVatAccount', label: '부가세예수금' },
  { field: 'purchaseAccount', label: '매입' },
  { field: 'inputVatAccount', label: '부가세대급금' },
  { field: 'payableAccount', label: '외상매입금' },
  { field: 'bankAccount', label: '보통예금' },
  { field: 'cashAccount', label: '현금' },
  { field: 'notesReceivableAccount', label: '받을어음' },
  { field: 'notesPayableAccount', label: '지급어음' },
  { field: 'badDebtAccount', label: '대손상각비' },
]

/**
 * The journal export for an accounting program (docs/architecture/adr/ADR-061-accounting-export.md): the period's invoices and
 * payments as balanced lines on the company's own account codes. FlowMat keeps no general ledger.
 */
export function AccountingExport({ projectId }: { projectId: string }) {
  const query = useAccountingProfileQuery(projectId)
  const save = useSaveAccountingProfile(projectId)
  const [codes, setCodes] = useState<AccountCodes | null>(null)
  const today = localToday(new Date())
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`)
  const [to, setTo] = useState(today)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (query.data) {
      const { projectId: _project, version: _version, ...loaded } = query.data
      setCodes(loaded)
    }
  }, [query.data])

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

  return <section aria-label={t('Accounting export')} style={{ display: 'grid', gap: 8 }}>
    <h2 style={{ margin: 0 }}>{t('Accounting export')}</h2>
    <p className="inspector-hint" style={{ margin: 0 }}>{t('The period\'s invoices, money in and money out as journal lines for your accounting program, on your account codes.')}</p>
    {codes && <details>
      <summary>{t('Account codes')}</summary>
      <form aria-label={t('Account codes')} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 6 }}
        onSubmit={(event) => {
          event.preventDefault()
          if (query.data) save.mutate({ codes, expectedVersion: query.data.version })
        }}>
        {ACCOUNTS.map(({ field, label }) => <label key={field} style={{ display: 'grid', gap: 2 }}>{label}
          <input value={codes[field] ?? ''} maxLength={20} onChange={(event) => setCodes({ ...codes, [field]: event.target.value })} /></label>)}
        {save.isError && <p role="alert">{errorMessage(save.error)}</p>}
        {save.isSuccess && <p role="status">{t('Saved.')}</p>}
        <button type="submit" disabled={save.isPending}>{t('Save account codes')}</button>
      </form>
    </details>}
    <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
      <label>{t('From date')}<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>{t('To date')}<input type="date" value={to} onChange={(event) => setTo(event.target.value)} /></label>
      <button type="button" disabled={busy || !from || !to} onClick={() => void download()}>{t('Download journal CSV')}</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>
}
