import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useBillingProfileQuery, useOpenInvoicesQuery } from '../../../entities/billing/api/useBilling'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import { pastDueInvoices } from '../model/collectionModel'
import './billing.css'

/**
 * A payment reminder to print or save as PDF (ADR-113): the customer's invoices past due today and their total. The account and
 * the day to pay by are typed for the sheet and kept nowhere.
 */
export function ReminderPrintRoute() {
  const { projectId = '', partnerId = '' } = useParams<{ projectId: string; partnerId: string }>()
  const profile = useBillingProfileQuery(projectId)
  const open = useOpenInvoicesQuery(projectId)
  const [payBy, setPayBy] = useState('')
  const [account, setAccount] = useState('')
  const today = localToday(new Date())
  if (profile.isPending || open.isPending) return <p className="billing-route">{t('Loading...')}</p>
  if (!open.data) return <p role="alert" className="billing-route">{errorMessage(open.error, t('Could not load the invoices.'))}</p>
  const late = pastDueInvoices(open.data, partnerId, today)
  const company = profile.data
  const newest = late[late.length - 1]
  return <div className="billing-route invoice-print">
    <div className="no-print ui-print-bar">
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/collections`} className="ui-back-link">{t('Back to overdue follow-up')}</Link>
      <button type="button" disabled={!newest} onClick={() => window.print()}>{t('Print')}</button>
    </div>
    {!newest ? <p>{t('This customer has nothing past due.')}</p> : <>
      <form className="no-print ui-flex-row" aria-label={t('For the sheet')} onSubmit={(event) => event.preventDefault()}>
        <label>{t('Please pay by')}<input type="date" value={payBy} onChange={(event) => setPayBy(event.target.value)} /></label>
        <label>{t('Account to pay into')}<input value={account} maxLength={200} onChange={(event) => setAccount(event.target.value)} /></label>
      </form>
      <h1>{t('Payment reminder')}</h1>
      <p>{t('To {name}', { name: newest.partnerName })}</p>
      <p>{t('As of {date}, the invoices below are past their due date. Please check them and pay. If you have paid already, please disregard this notice.', { date: today })}</p>
      <table aria-label={t('Invoices past due')} data-width="full" data-align="left">
        <thead><tr><th>{t('Invoice')}</th><th>{t('Issue date')}</th><th>{t('Pay by')}</th><th className="num">{t('Days late')}</th><th className="num">{t('Balance')}</th></tr></thead>
        <tbody>{late.map((one) => <tr key={one.invoiceId}>
          <td>{one.invoiceNumber}</td><td>{one.issueDate}</td><td>{one.dueDate}</td><td className="num">{one.daysLate}</td><td className="num">{won(one.balance)}</td>
        </tr>)}</tbody>
        <tfoot><tr><th colSpan={4}>{t('Total')}</th><th className="num">{won(late.reduce((sum, one) => sum + one.balance, 0))}</th></tr></tfoot>
      </table>
      <dl className="note-facts">
        {payBy && <><dt>{t('Please pay by')}</dt><dd>{payBy}</dd></>}
        {account.trim() && <><dt>{t('Account to pay into')}</dt><dd>{account.trim()}</dd></>}
        <dt>{t('From')}</dt><dd>{company?.companyName ?? newest.companyName}</dd>
        {company?.email && <><dt>{t('Email')}</dt><dd>{company.email}</dd></>}
      </dl>
    </>}
  </div>
}
