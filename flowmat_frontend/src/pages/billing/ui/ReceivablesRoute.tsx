import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  useCustomerPaymentsQuery,
  useInvoicesQuery,
  usePaymentMutations,
  useReceivablesQuery,
  type PaymentMethod,
} from '../../../entities/billing/api/useBilling'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { localToday } from '../../../shared/lib/localDate'
import { customerPaymentInput, PAYMENT_METHODS } from '../model/paymentModel'
import { AgingTable, PaymentTable, RecordPaymentForm } from './PaymentParts'
import './billing.css'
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
  const invoices = useInvoicesQuery(projectId).data ?? []
  const payments = useCustomerPaymentsQuery(projectId)
  const { record, apply, cancel } = usePaymentMutations(projectId)
  return <div className="billing-route app-page">
    <Link to={`/projects/${encodeURIComponent(projectId)}/billing`} style={{ fontSize: 13, color: 'var(--accent)' }}>{t('Back to invoices')}</Link>
    <h1>{t('Receivables')}</h1>
    <p className="inspector-hint">{t('What each customer owes, by how long it is past due. Record money as it comes in; it pays the invoices that fall due first unless you say otherwise.')}</p>
    <div className="billing-layout">
      <div style={{ minWidth: 0, display: 'grid', gap: 16, alignContent: 'start' }}>
        <AgingTable title={t('What customers owe')} tableLabel={t('Receivables')} partyLabel={t('Customer')} settledLabel={t('Received')}
          emptyText={t('Nobody owes anything.')} rows={owed.data?.map((row) => ({ ...row, settled: row.received }))}
          isPending={owed.isPending} error={owed.error} asOf={asOf} onAsOf={setAsOf} />
        <PaymentTable partyLabel={t('Customer')} dateLabel={t('Received on')} isPending={payments.isPending} error={payments.error}
          rows={payments.data?.map((one) => ({ ...one, date: one.receivedOn }))} applying={apply.isPending} cancelling={cancel.isPending}
          failure={apply.error ?? cancel.error}
          onApply={(paymentId, requestId, done) => apply.mutate({ paymentId, requestId }, { onSettled: done })}
          onCancel={(paymentId, reason) => cancel.mutate({ paymentId, reason })} />
        <RefundPanel projectId={projectId} payments={payments.data ?? []} />
        <BankDepositPanel projectId={projectId} customers={customers} />
      </div>
      <RecordPaymentForm<PaymentMethod> formLabel={t('Record a payment')} partyLabel={t('Customer')} choosePartyText={t('Choose a customer')}
        parties={customers} invoices={invoices} methods={PAYMENT_METHODS} defaultMethod="bank_transfer" dateLabel={t('Received on')}
        referenceLabel={t('Payer or memo')}
        noOpenText={t('This customer has no invoice left to pay; the money stays on no invoice until one is issued.')}
        pending={record.isPending} error={record.error} recordedNumber={record.data?.paymentNumber ?? null}
        onRecord={(draft, done) => record.mutate(customerPaymentInput(draft), { onSuccess: done })} />
    </div>
  </div>
}
