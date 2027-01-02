import { useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useBillingProfileQuery, useInvoiceMutations } from '../../../entities/billing/api/useBilling'
import {
  useEnterOpeningBalances, useOpeningBalancesQuery, type OpeningResultDto, type OpeningRowInput,
} from '../../../entities/billing/api/useOpeningBalances'
import type { LedgerSide } from '../../../entities/billing/api/usePartnerLedger'
import { usePurchaseMutations } from '../../../entities/billing/api/usePurchases'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { t } from '../../../shared/i18n/t'
import { addressParams } from '../../../shared/lib/addressParams'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { DateInput } from '../../../shared/ui/DateInput'
import { PageHeader } from '../../../shared/ui/PageHeader'
import { EmptyState, LoadingState } from '../../../shared/ui/States'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'
import { won } from '../model/billingModel'
import { monthBefore, monthDays } from '../model/monthEndModel'
import { openingOutcomeText, openingRowsFromCsv, openingShown, openingTemplate, readProblem, sideOf } from '../model/openingModel'
import { inClosedMonth } from '../model/periodCloseModel'
import { ClosedCancelNote, useClosedThrough } from './ClosedMonth'
import { newRequestId } from './PaymentParts'
import './billing.css'

/**
 * What was owed before the company moved in (docs/architecture/adr/ADR-126-opening-balances.md): from a sheet, looked at before it is
 * entered, or one at a time; and what was entered, to cancel a wrong one.
 */
export function OpeningBalancesRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [params, setParams] = useSearchParams()
  const side = sideOf(params.get('side'))
  const [asOf, setAsOf] = useState(() => monthDays(monthBefore(localToday(new Date()))).to)
  const company = useBillingProfileQuery(projectId)
  const at = `/projects/${encodeURIComponent(projectId)}/billing`
  const needsCompany = side === 'receivable' && company.isSuccess && !company.data
  return <div className="billing-route app-page">
    <Link to={`${at}/${side === 'receivable' ? 'receivables' : 'payables'}`} className="ui-back-link">
      {side === 'receivable' ? t('Back to receivables') : t('Back to payables')}</Link>
    <PageHeader title={t('Opening balances')} />
    <p className="inspector-hint">{t('What was still owed when you moved here. It is paid and aged like an invoice, and is not in sales, purchases, tax or stock.')}</p>
    <div className="ui-flex-row month-end__choices">
      <label>{t('Opening balances of')}<select value={side}
        onChange={(event) => setParams({ ...Object.fromEntries(addressParams()), side: event.target.value }, { replace: true })}>
        <option value="receivable">{t('Money owed to us')}</option>
        <option value="payable">{t('Money we owe')}</option>
      </select></label>
      <label>{t('Last day of the old books')}<DateInput value={asOf} onChange={setAsOf} /></label>
    </div>
    {needsCompany && <p role="status" className="ui-warning">{t('Enter your business details before entering what customers owe.')}{' '}
      <Link to={at}>{t('Company details')}</Link></p>}
    <Entry key={`${side} ${asOf}`} projectId={projectId} side={side} asOf={asOf} stopped={needsCompany || !asOf} />
    <Entered projectId={projectId} side={side} />
  </div>
}

function Entry({ projectId, side, asOf, stopped }: { projectId: string; side: LedgerSide; asOf: string; stopped: boolean }) {
  const all = usePartnersQuery(projectId).data ?? []
  const partners = all.filter((one) => side === 'receivable' ? one.customer : one.supplier)
  const look = useEnterOpeningBalances(projectId, side)
  const enter = useEnterOpeningBalances(projectId, side)
  const [sheet, setSheet] = useState<{ name: string; rows: OpeningRowInput[]; ignored: string[] } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [done, setDone] = useState<OpeningResultDto | null>(null)
  const requestId = useRef(newRequestId('opening'))
  const reading = useRef(0)

  async function choose(file: TableFile | undefined) {
    const mine = ++reading.current
    setSheet(null); setProblem(null); setDone(null)
    look.reset(); enter.reset()
    if (!file) return
    let text: string
    try {
      text = await file.text()
    } catch {
      if (mine === reading.current) setProblem(t('The file could not be read. Choose it again.'))
      return
    }
    if (mine !== reading.current) return
    const read = openingRowsFromCsv(text)
    if (!read.ok) return setProblem(readProblem(read))
    requestId.current = newRequestId('opening')
    setSheet({ name: file.name, rows: read.rows, ignored: read.ignored })
    look.mutate({ asOf, rows: read.rows, dryRun: true, requestId: null })
  }

  function template() {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([openingTemplate(partners.filter((one) => one.active))], { type: 'text/csv;charset=utf-8' }))
    link.download = `opening-${side}.csv`
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return <section aria-label={t('Enter opening balances')} className="ui-stack--snug opening-stack">
    <h2 className="ui-flush">{t('From a sheet')}</h2>
    <p className="inspector-hint ui-flush">{t('One line for each partner, or one for each old document: partner, balance, and if you have them the document date, due date and number.')}</p>
    <div className="ui-flex-row">
      <TableFileInput caption={<span>{t('Import Excel or CSV')}</span>} label={t('Opening balances file')} disabled={stopped || enter.isPending}
        accepts={(csv) => openingRowsFromCsv(csv).ok} onFile={(file) => void choose(file)} />
      <button type="button" onClick={template}>{t('Download a sheet to fill in')}</button>
    </div>
    {problem && <p role="alert">{problem}</p>}
    {look.isPending && <p role="status">{t('Reading and checking the file...')}</p>}
    {(look.isError || enter.isError) && <p role="alert">{errorMessage(look.error ?? enter.error)}</p>}
    {sheet && look.data && !done && <>
      {sheet.ignored.length > 0 && <p className="inspector-hint ui-flush">{t('ignored columns: {columns}', { columns: sheet.ignored.join(', ') })}</p>}
      <Told name={sheet.name} told={look.data} />
      <button type="button" data-align="start" disabled={stopped || look.data.entered === 0 || enter.isPending} onClick={() =>
        enter.mutate({ asOf, rows: sheet.rows, dryRun: false, requestId: requestId.current }, { onSuccess: setDone })}>
        {t('Enter {count} balances, {total}', { count: look.data.entered, total: won(look.data.totalAmount) })}</button>
    </>}
    {sheet && done && <Told name={sheet.name} told={done} />}
    <OneEntry projectId={projectId} side={side} asOf={asOf} partners={partners} stopped={stopped} />
  </section>
}

/** What each line of the sheet will do or did; its line in the file is one more than its row. */
function Told({ name, told }: { name: string; told: OpeningResultDto }) {
  const { rows, nothing } = openingShown(told)
  return <div role="group" aria-label={t('Lines of {name}', { name })} className="ui-stack--close opening-stack">
    <p role="status" className="ui-flush"><strong>{told.dryRun
      ? t('{count} to enter, {total} in all; {refused} cannot be entered.', { count: told.entered, total: won(told.totalAmount), refused: told.refused })
      : t('{count} entered, {total} in all; {refused} not entered.', { count: told.entered, total: won(told.totalAmount), refused: told.refused })}</strong>{' '}
      {nothing > 0 && t('{count} lines with no balance were passed over.', { count: nothing })}</p>
    <div className="ui-scroll-x" role="group" aria-label={t('Opening balance lines')} tabIndex={0}>
      <table aria-label={t('Opening balance lines')} data-width="full" data-align="left">
        <thead><tr><th>{t('Line')}</th><th>{t('Partner')}</th><th>{t('Outcome')}</th><th className="num">{t('Amount')}</th><th>{t('Date')}</th>
          <th>{t('Payment due')}</th><th>{t('Old number')}</th></tr></thead>
        <tbody>{rows.map((row) => <tr key={row.row}>
          <td>{row.row + 1}</td><td>{row.partnerName ?? '—'}</td>
          <td>{openingOutcomeText(row.outcome, told.dryRun)}{row.outcome === 'entered' && row.number ? ` · ${row.number}` : ''}
            {row.message && <div className="ui-warning">{translateServerMessage(row.message)}</div>}</td>
          <td className="num">{won(row.amount)}</td><td className="ui-nowrap-text">{row.date ?? '—'}</td>
          <td className="ui-nowrap-text">{row.dueDate ?? '—'}</td><td>{row.reference ?? ''}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </div>
}

const BLANK = { partnerId: '', amount: '', date: '', dueDate: '', reference: '' }

function OneEntry({ projectId, side, asOf, partners, stopped }: {
  projectId: string; side: LedgerSide; asOf: string; stopped: boolean
  partners: { partnerId: string; partnerName: string }[]
}) {
  const enter = useEnterOpeningBalances(projectId, side)
  const [form, setForm] = useState(BLANK)
  const requestId = useRef(newRequestId('opening'))
  const row = enter.data?.rows[0]
  return <form aria-label={t('Enter one balance')} className="ui-stack--snug" onSubmit={(event) => {
    event.preventDefault()
    const partnerName = partners.find((one) => one.partnerId === form.partnerId)?.partnerName
    enter.mutate({ asOf, dryRun: false, requestId: requestId.current,
      rows: [{ partnerName, amount: form.amount, date: form.date, dueDate: form.dueDate, reference: form.reference }] }, {
      onSuccess: (told) => {
        requestId.current = newRequestId('opening')
        if (told.entered > 0) setForm(BLANK)
      },
    })
  }}>
    <h2 className="ui-flush">{t('One at a time')}</h2>
    <div className="ui-flex-row">
      <label>{side === 'receivable' ? t('Customer') : t('Supplier')}<select value={form.partnerId} required
        onChange={(event) => setForm({ ...form, partnerId: event.target.value })}>
        <option value="">{side === 'receivable' ? t('Choose a customer') : t('Choose a supplier')}</option>
        {partners.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
      </select></label>
      <label>{t('Balance')}<input inputMode="numeric" value={form.amount} maxLength={22} required
        onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
      <label>{t('Document date')}<DateInput value={form.date} onChange={(date) => setForm({ ...form, date })} /></label>
      <label>{t('Payment due')}<DateInput value={form.dueDate} onChange={(dueDate) => setForm({ ...form, dueDate })} /></label>
      <label>{t('Old number')}<input value={form.reference} maxLength={50} onChange={(event) => setForm({ ...form, reference: event.target.value })} /></label>
    </div>
    <p className="inspector-hint ui-flush">{t('Left blank, the document date is the last day of the old books, and the due date follows the payment terms.')}</p>
    {enter.isError && <p role="alert">{errorMessage(enter.error)}</p>}
    {row?.outcome === 'entered' && <p role="status">{t('{number} entered: {partner}, {amount}.',
      { number: row.number ?? '', partner: row.partnerName ?? '', amount: won(row.amount) })}</p>}
    {row && row.outcome !== 'entered' && <p role="alert">{openingOutcomeText(row.outcome, false)}{row.message ? `: ${translateServerMessage(row.message)}` : ''}</p>}
    <button type="submit" data-align="start" disabled={stopped || enter.isPending}>{t('Enter balance')}</button>
  </form>
}

function Entered({ projectId, side }: { projectId: string; side: LedgerSide }) {
  const query = useOpeningBalancesQuery(projectId, side)
  const { cancel: cancelSale } = useInvoiceMutations(projectId)
  const { cancelInvoice: cancelPurchase } = usePurchaseMutations(projectId)
  const cancel = side === 'receivable' ? cancelSale : cancelPurchase
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const closed = useClosedThrough()
  const rows = query.data ?? []
  const standing = rows.filter((one) => !one.cancelled)
  return <section aria-label={t('Entered')} className="ui-stack--snug opening-stack month-end__result">
    <h2 className="ui-flush">{t('Entered')}</h2>
    {query.isPending && <LoadingState message={t('Loading...')} />}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.isSuccess && rows.length === 0 && <EmptyState message={t('No opening balances yet.')} />}
    {rows.length > 0 && <div className="ui-scroll-x" role="group" aria-label={t('Opening balances')} tabIndex={0}>
      <table aria-label={t('Opening balances')} data-width="full" data-align="left">
        <thead><tr><th>{t('Number')}</th><th>{side === 'receivable' ? t('Customer') : t('Supplier')}</th><th>{t('Old number')}</th><th>{t('Date')}</th>
          <th>{t('Payment due')}</th><th className="num">{t('Amount')}</th><th className="num">{t('Balance')}</th><th>{t('Status')}</th>
          <th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
        <tbody>{rows.map((one) => <tr key={one.invoiceId} className={one.cancelled ? 'is-off' : undefined}>
          <td className="ui-nowrap-text">{one.number}</td><td>{one.partnerName}</td><td>{one.reference ?? '—'}</td>
          <td className="ui-nowrap-text">{one.date}</td><td className="ui-nowrap-text">{one.dueDate}</td>
          <td className="num">{won(one.amount)}</td><td className="num">{won(one.balance)}</td>
          <td><StatusMark tone={one.cancelled ? 'off' : one.balance === 0 ? 'good' : 'doing'}>
            {one.cancelled ? t('Cancelled') : one.balance === 0 ? t('Paid in full') : t('Entered')}</StatusMark></td>
          <td className="ui-cluster">{!one.cancelled && (inClosedMonth(closed, one.date) ? <ClosedCancelNote closedThrough={closed!} /> : <>
            <input aria-label={t('Reason to cancel {number}', { number: one.number })} value={reasons[one.invoiceId] ?? ''} maxLength={500}
              data-width="reason" placeholder={t('Reason to cancel')}
              onChange={(event) => setReasons({ ...reasons, [one.invoiceId]: event.target.value })} />
            <button type="button" aria-label={t('Cancel {number}', { number: one.number })} disabled={cancel.isPending || !(reasons[one.invoiceId] ?? '').trim()}
              onClick={() => cancel.mutate({ invoiceId: one.invoiceId, reason: (reasons[one.invoiceId] ?? '').trim() })}>{t('Cancel')}</button>
          </>)}</td>
        </tr>)}</tbody>
        <tfoot><tr><td /><th colSpan={4}>{t('Total')}</th><th className="num">{won(standing.reduce((sum, one) => sum + one.amount, 0))}</th>
          <th className="num">{won(standing.reduce((sum, one) => sum + one.balance, 0))}</th><td colSpan={2} /></tr></tfoot>
      </table>
    </div>}
    {cancel.isError && <p role="alert">{errorMessage(cancel.error)}</p>}
  </section>
}
