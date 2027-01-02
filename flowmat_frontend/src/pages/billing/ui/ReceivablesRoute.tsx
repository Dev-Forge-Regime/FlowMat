import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  useCustomerPaymentPages,
  useOpenInvoicesQuery,
  usePaymentMutations,
  useReceivablesQuery,
  type PaymentMethod,
} from '../../../entities/billing/api/useBilling'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { localToday } from '../../../shared/lib/localDate'
import { customerPaymentInput, PAYMENT_METHODS } from '../model/paymentModel'
import { AgingTable, PaymentTable, RecordPaymentForm, usePaymentFinding } from './PaymentParts'
import './billing.css'
import { useEntryForm } from './useEntryForm'
import { PageHeader } from '../../../shared/ui/PageHeader'
import { BankDepositPanel } from './BankDepositPanel'
import { RefundPanel } from './RefundPanel'

/**
 * What customers owe and the money they sent (docs/architecture/adr/ADR-057-customer-payments.md): balances by days past due,
 * payments put on the invoices that fall due first unless named otherwise, and money on no invoice yet.
 */
export function ReceivablesRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const [asOf, setAsOf] = useState(() => localToday(new Date()))
  const owed = useReceivablesQuery(projectId, asOf)
  const customers = (usePartnersQuery(projectId).data ?? []).filter((one) => one.customer)
  const invoices = useOpenInvoicesQuery(projectId).data ?? []
  const finding = usePaymentFinding()
  const payments = useCustomerPaymentPages(projectId, finding.filter)
  const { record, apply, cancel, release } = usePaymentMutations(projectId)
  const form = useEntryForm(t('Record a payment'))
  return <div className="billing-route app-page">
    <div className="ui-flex-row">
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing`} className="ui-back-link">{t('Back to invoices')}</Link>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/ledger?side=receivable`} className="ui-back-link">{t('Partner ledger')}</Link>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/collections`} className="ui-back-link">{t('Overdue follow-up')}</Link>
      <Link to={`/projects/${encodeURIComponent(projectId)}/billing/opening-balances?side=receivable`} className="ui-back-link">{t('Opening balances')}</Link>
    </div>
    <PageHeader title={t('Receivables')}>{form.button}</PageHeader>
    <p className="inspector-hint">{t('What each customer owes, by how long it is past due. Record money as it comes in; it pays the invoices that fall due first unless you say otherwise.')}</p>
    <div className="billing-layout">
      <div className="ui-column ui-field--shrink">
        <AgingTable title={t('What customers owe')} tableLabel={t('Receivables')} partyLabel={t('Customer')} invoicedLabel={t('Invoiced')} settledLabel={t('Received')}
          emptyText={t('Nobody owes anything.')} rows={owed.data?.map((row) => ({ ...row, settled: row.received }))}
          isPending={owed.isPending} error={owed.error} asOf={asOf} onAsOf={setAsOf} />
        <PaymentTable side="received" partyLabel={t('Customer')} dateLabel={t('Received on')} isPending={payments.isPending} error={payments.error}
          rows={payments.data?.pages.flatMap((page) => page.items).map((one) => ({ ...one, date: one.receivedOn }))}
          finding={finding} more={payments} applying={apply.isPending} cancelling={cancel.isPending}
          failure={apply.error ?? cancel.error ?? release.error} releasing={release.isPending}
          onRelease={(input, done) => release.mutate(input, { onSuccess: done })}
          onApply={(paymentId, requestId, done) => apply.mutate({ paymentId, requestId }, { onSettled: done })}
          onCancel={(paymentId, reason) => cancel.mutate({ paymentId, reason })} />
        <RefundPanel projectId={projectId} />
        <BankDepositPanel projectId={projectId} customers={customers} />
      </div>
      <div ref={form.entry} className="billing-entry" data-open={form.open || undefined}>
        <RecordPaymentForm<PaymentMethod> side="received" formLabel={t('Record a payment')} partyLabel={t('Customer')} choosePartyText={t('Choose a customer')}
          parties={customers} invoices={invoices} methods={PAYMENT_METHODS} defaultMethod="bank_transfer" dateLabel={t('Received on')}
          referenceLabel={t('Payer or memo')}
          noOpenText={t('This customer has no invoice left to pay; the money stays on no invoice until one is issued.')}
          pending={record.isPending} error={record.error} recordedNumber={record.data?.paymentNumber ?? null}
          onRecord={(draft, done) => record.mutate(customerPaymentInput(draft), { onSuccess: done })} />
      </div>
    </div>
  </div>
}
