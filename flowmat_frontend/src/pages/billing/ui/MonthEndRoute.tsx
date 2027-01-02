import { useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  useIssueMonthInvoices, useMonthInvoicesQuery, type MonthCustomerDto, type MonthInvoiceResultDto, type MonthInvoicesDto, type TaxType,
} from '../../../entities/billing/api/useBilling'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { addressParams } from '../../../shared/lib/addressParams'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { askConfirm } from '../../../shared/ui/ask'
import { DateInput } from '../../../shared/ui/DateInput'
import { PageHeader } from '../../../shared/ui/PageHeader'
import { EmptyState, LoadingState } from '../../../shared/ui/States'
import { invoiceTotals, taxTypeText, won } from '../model/billingModel'
import { blockedText, chosenCustomers, monthBefore, monthDays, monthTotals, skippedText, taxTypeOf, type MonthChoices } from '../model/monthEndModel'
import { inClosedMonth } from '../model/periodCloseModel'
import { ClosedDateNote, useClosedThrough } from './ClosedMonth'
import { newRequestId } from './PaymentParts'
import './billing.css'

const TAX_TYPES: TaxType[] = ['taxable', 'zero_rated', 'exempt']

/**
 * A month's invoices in one go (docs/architecture/adr/ADR-125-month-end-batch.md): what shipped in the month and is on no invoice, one
 * row a customer, looked at first and then issued together; after it, what was issued and what was not and why.
 */
export function MonthEndRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [params, setParams] = useSearchParams()
  const month = params.get('month') ?? monthBefore(localToday(new Date()))
  const query = useMonthInvoicesQuery(projectId, month)
  const [result, setResult] = useState<{ month: string; names: Record<string, string>; told: MonthInvoiceResultDto } | null>(null)
  const at = `/projects/${encodeURIComponent(projectId)}/billing`
  const days = /^\d{4}-\d{2}$/.test(month) ? monthDays(month) : null
  return <div className="billing-route app-page">
    <Link to={at} className="ui-back-link">{t('Back to invoices')}</Link>
    <PageHeader title={t('Month end')} />
    <p className="inspector-hint">{t('Issues one invoice for each customer, for everything shipped in the month that is on no invoice yet. Look at the list first and untick who should wait.')}</p>
    <div className="ui-flex-row month-end__choices">
      <label>{t('Month')}<input type="month" value={month} placeholder="2041-09"
        onChange={(event) => setParams({ ...Object.fromEntries(addressParams()), month: event.target.value }, { replace: true })} /></label>
      {days && <Link to={`${at}/statements?from=${days.from}&to=${days.to}`}>{t('Statements for all customers')}</Link>}
    </div>
    {result && result.month === month && <Result at={at} names={result.names} told={result.told} />}
    {!days && <p role="status">{t('Choose a month.')}</p>}
    {days && query.isPending && <LoadingState message={t('Loading...')} />}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {days && query.data && <Waiting key={month} projectId={projectId} at={at} waiting={query.data}
      onDone={(told, names) => setResult({ month, names, told })} />}
  </div>
}

function Waiting({ projectId, at, waiting, onDone }: {
  projectId: string; at: string; waiting: MonthInvoicesDto
  onDone: (told: MonthInvoiceResultDto, names: Record<string, string>) => void
}) {
  const [choices, setChoices] = useState<MonthChoices>({ leftOut: new Set(), taxTypes: {} })
  const [issueDate, setIssueDate] = useState(waiting.lastDay)
  const closed = useClosedThrough()
  const partners = usePartnersQuery(projectId)
  const issue = useIssueMonthInvoices(projectId)
  // Kept until an answer comes: sent again after a lost one, nobody gets a second invoice.
  const requestId = useRef(newRequestId('month'))
  const { customers } = waiting
  const ready = customers.filter((one) => !one.blocked)
  const chosen = chosenCustomers(customers, choices)
  const totals = monthTotals(customers, choices)
  const noNumber = new Set((partners.data ?? []).filter((one) => !one.businessNumber).map((one) => one.partnerId))

  function tick(ids: string[], on: boolean) {
    const leftOut = new Set(choices.leftOut)
    for (const id of ids) if (on) leftOut.delete(id); else leftOut.add(id)
    setChoices({ ...choices, leftOut })
  }

  function send() {
    const input = { issueDate, requestId: requestId.current, customers: chosen.map((one) => ({
      partnerId: one.partnerId, taxType: taxTypeOf(one, choices), shipmentIds: one.shipments.map((shipment) => shipment.shipmentId) })) }
    const names = Object.fromEntries(customers.map((one) => [one.partnerId, one.partnerName]))
    void askConfirm({
      message: t('{count} invoices dated {date}, {total} in all, will be issued.', { count: chosen.length, date: issueDate, total: won(totals.total) }),
      action: t('Issue invoices'),
    }).then((yes) => {
      if (yes) issue.mutate(input, { onSuccess: (told) => { requestId.current = newRequestId('month'); onDone(told, names) } })
    })
  }

  return <>
    {!waiting.companyKnown && <p role="status" className="ui-warning">{t('Enter your business details before issuing invoices.')}{' '}
      <Link to={at}>{t('Company details')}</Link></p>}
    {waiting.earlierShipments > 0 && waiting.earliestMonth && <p role="status" className="ui-warning">
      {t('{count} shipments of earlier months are on no invoice and not in this list.', { count: waiting.earlierShipments })}{' '}
      <Link to={`?month=${waiting.earliestMonth}`}>{t('Show {month}', { month: waiting.earliestMonth })}</Link></p>}
    {customers.length === 0 ? <EmptyState message={t('Nothing shipped in this month is waiting for an invoice.')} /> : <>
      <div className="ui-scroll-x" role="group" aria-label={t('Customers to invoice')} tabIndex={0}>
        <table aria-label={t('Customers to invoice')} data-width="full" data-align="left">
          <thead><tr>
            <th><input type="checkbox" aria-label={t('All customers')} disabled={ready.length === 0}
              checked={ready.length > 0 && chosen.length === ready.length}
              onChange={(event) => tick(ready.map((one) => one.partnerId), event.target.checked)} /></th>
            <th>{t('Customer')}</th><th>{t('Shipments')}</th><th>{t('Tax type')}</th><th className="num">{t('Supply')}</th>
            <th className="num">{t('Tax')}</th><th className="num">{t('Total')}</th>
          </tr></thead>
          <tbody>{customers.map((one) => <CustomerRow key={one.partnerId} customer={one} taxType={taxTypeOf(one, choices)}
            chosen={!one.blocked && !choices.leftOut.has(one.partnerId)} noNumber={noNumber.has(one.partnerId)}
            onTick={(on) => tick([one.partnerId], on)}
            onTaxType={(type) => setChoices({ ...choices, taxTypes: { ...choices.taxTypes, [one.partnerId]: type } })} />)}</tbody>
          <tfoot><tr><td /><th colSpan={3}>{t('{count} of {all} customers', { count: chosen.length, all: customers.length })}</th>
            <th className="num">{won(totals.supply)}</th><th className="num">{won(totals.tax)}</th><th className="num">{won(totals.total)}</th></tr></tfoot>
        </table>
      </div>
      <div className="ui-flex-row month-end__choices">
        <label>{t('Issue date')}<DateInput value={issueDate} onChange={setIssueDate} /></label>
        <button type="button" disabled={chosen.length === 0 || !issueDate || !waiting.companyKnown || issue.isPending
          || inClosedMonth(closed, issueDate)} onClick={send}>
          {issue.isPending ? t('Issuing invoices...') : t('Issue {count} invoices', { count: chosen.length })}</button>
      </div>
      <ClosedDateNote closedThrough={closed} date={issueDate} />
      {waiting.lastDay >= localToday(new Date()) && <p role="status" className="ui-warning ui-flush">
        {t('This month has not ended. What ships later needs another invoice.')}</p>}
    </>}
    {issue.isError && <p role="alert">{errorMessage(issue.error)} {t('Some may have been issued; the list shows what is left. Sending again bills nobody twice.')}</p>}
  </>
}

function CustomerRow({ customer, taxType, chosen, noNumber, onTick, onTaxType }: {
  customer: MonthCustomerDto; taxType: TaxType; chosen: boolean; noNumber: boolean
  onTick: (on: boolean) => void; onTaxType: (type: TaxType) => void
}) {
  const name = customer.partnerName
  const totals = invoiceTotals([customer.supplyAmount], taxType)
  return <tr className={customer.blocked ? 'is-off' : undefined}>
    <td>{!customer.blocked && <input type="checkbox" aria-label={t('Invoice {name}', { name })} checked={chosen}
      onChange={(event) => onTick(event.target.checked)} />}</td>
    <td>{name}
      {customer.blocked && <div className="ui-warning">{t('Cannot be issued here')}: {blockedText(customer.blocked)}</div>}
      {!customer.blocked && noNumber && <div className="inspector-hint ui-flush">{t('No business number, which a tax invoice needs.')}</div>}
    </td>
    <td><details>
      <summary className="ui-click">{t('{count} shipments', { count: customer.shipments.length })}</summary>
      <ul>{customer.shipments.map((one) => <li key={one.shipmentId}>
        {one.shipmentNumber} · {one.orderNumber ?? '—'} · {one.shippedOn} · {won(one.supplyAmount)}</li>)}</ul>
    </details></td>
    <td>{customer.blocked ? '—' : <select aria-label={t('Tax type of {name}', { name })} value={taxType}
      onChange={(event) => onTaxType(event.target.value as TaxType)}>
      {TAX_TYPES.map((type) => <option key={type} value={type}>{taxTypeText(type)}</option>)}
    </select>}</td>
    <td className="num">{won(totals.supply)}</td><td className="num">{won(totals.tax)}</td><td className="num">{won(totals.total)}</td>
  </tr>
}

/** What the batch came to. The skipped are first, as they are what is left to do. */
function Result({ at, names, told }: { at: string; names: Record<string, string>; told: MonthInvoiceResultDto }) {
  const rows = [...told.rows].sort((a, b) => Number(a.outcome === 'issued') - Number(b.outcome === 'issued'))
  return <section aria-label={t('What was issued')} className="ui-stack--close month-end__result">
    <p role="status" className="ui-flush"><strong>{told.skipped === 0 ? t('{count} invoices issued.', { count: told.issued })
      : t('{count} invoices issued, {skipped} not issued.', { count: told.issued, skipped: told.skipped })}</strong></p>
    <details open={told.skipped > 0}>
      <summary className="ui-click">{t('What was issued')}</summary>
      <div className="ui-scroll-x" role="group" aria-label={t('What was issued')} tabIndex={0}>
        <table aria-label={t('What was issued')} data-width="full" data-align="left">
          <thead><tr><th>{t('Customer')}</th><th>{t('Outcome')}</th><th className="num">{t('Total')}</th></tr></thead>
          <tbody>{rows.map((row) => <tr key={row.partnerId}>
            <td>{names[row.partnerId] ?? row.partnerId}</td>
            <td>{row.outcome === 'issued' ? <>{t('Issued')} · <Link to={`${at}/invoices/${encodeURIComponent(row.invoiceId ?? '')}`}>{row.invoiceNumber}</Link></>
              : <>{t('Not issued')}: {skippedText(row)}</>}</td>
            <td className="num">{won(row.totalAmount)}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </section>
}
