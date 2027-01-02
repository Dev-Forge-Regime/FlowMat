import { Fragment, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  CONTACT_METHODS, useCollectionContactsQuery, useCollectionMutations, useOverdueCustomersQuery,
  type CollectionContactDto, type ContactMethod, type OverdueCustomerDto,
} from '../../../entities/billing/api/useCollections'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../model/billingModel'
import { newRequestId } from './PaymentParts'
import { typedWriteOff } from './WriteOffPanel'
import './billing.css'

function methodText(method: ContactMethod): string {
  switch (method) {
    case 'phone': return t('Phone')
    case 'visit': return t('Visit')
    case 'email': return t('Email')
    case 'letter': return t('Letter')
    case 'other': return t('Other')
  }
}

function promiseText(contact: CollectionContactDto): string {
  return contact.promisedOn ? t('{amount} by {date}', { amount: won(contact.promisedAmount), date: contact.promisedOn }) : '—'
}

/** One customer's contacts: a new one, and those before with a way to take one back. */
function Contacts({ projectId, customer }: { projectId: string; customer: OverdueCustomerDto }) {
  const history = useCollectionContactsQuery(projectId, customer.partnerId)
  const { record, cancel } = useCollectionMutations(projectId)
  const [contactedOn, setContactedOn] = useState(() => localToday(new Date()))
  const [method, setMethod] = useState<ContactMethod>('phone')
  const [note, setNote] = useState('')
  const [promisedOn, setPromisedOn] = useState('')
  const [promised, setPromised] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [reasons, setReasons] = useState<Record<string, string>>({})
  const requestId = useRef(newRequestId('collection-contact'))
  const shown = problem ?? (record.isError ? errorMessage(record.error) : cancel.isError ? errorMessage(cancel.error) : null)

  function submit() {
    const amount = typedWriteOff(promised, customer.pastDueAmount)
    if (amount === undefined) return setProblem(t('Promise whole won, more than 0 and at most {amount}.', { amount: won(customer.pastDueAmount) }))
    if (amount !== null && !promisedOn) return setProblem(t('Say by when the amount is promised.'))
    setProblem(null)
    record.mutate({ partnerId: customer.partnerId, contactedOn, method, note: note.trim() || null, promisedOn: promisedOn || null,
      promisedAmount: amount, requestId: requestId.current }, {
      onSuccess: () => {
        requestId.current = newRequestId('collection-contact')
        setNote('')
        setPromisedOn('')
        setPromised('')
      },
    })
  }

  return <section aria-label={t('Contacts with {name}', { name: customer.partnerName })} className="ui-stack--snug">
    <div className="ui-toolbar-end">
      <label>{t('Asked on')}<input type="date" value={contactedOn} onChange={(event) => setContactedOn(event.target.value)} /></label>
      <label>{t('Method')}<select value={method} onChange={(event) => setMethod(event.target.value as ContactMethod)}>
        {CONTACT_METHODS.map((one) => <option key={one} value={one}>{methodText(one)}</option>)}
      </select></label>
      <label>{t('Promised by')}<input type="date" value={promisedOn} onChange={(event) => setPromisedOn(event.target.value)} /></label>
      <label>{t('Promised amount')}<input inputMode="numeric" value={promised} data-width="money" placeholder={won(customer.pastDueAmount)}
        onChange={(event) => setPromised(event.target.value)} /></label>
      <label className="ui-field--rest">{t('Note')}<input value={note} maxLength={500} onChange={(event) => setNote(event.target.value)} /></label>
      <button type="button" disabled={record.isPending} onClick={submit}>{t('Record contact')}</button>
    </div>
    {shown && <p role="alert">{shown}</p>}
    {history.isError && <p role="alert">{errorMessage(history.error)}</p>}
    {history.data && history.data.length > 0 && <div className="ui-scroll-x"><table aria-label={t('Contacts with {name}', { name: customer.partnerName })}>
      <thead><tr><th>{t('Asked on')}</th><th>{t('Method')}</th><th className="num">{t('Past due then')}</th><th>{t('Promise')}</th><th>{t('Note')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{history.data.map((one) => <tr key={one.contactId} className={one.cancelledAt ? 'is-off' : undefined}>
        <td className="ui-nowrap-text">{one.contactedOn}</td><td>{methodText(one.method)}</td><td className="num">{won(one.pastDueAmount)}</td>
        <td>{promiseText(one)}</td><td>{one.note ?? '—'}</td>
        <td>{one.cancelledAt ? t('Cancelled: {reason}', { reason: one.cancelReason ?? '' }) : <span className="ui-cluster">
          <input aria-label={t('Reason to cancel the contact of {date}', { date: one.contactedOn })} value={reasons[one.contactId] ?? ''}
            maxLength={500} data-width="reason" placeholder={t('Reason to cancel')}
            onChange={(event) => setReasons({ ...reasons, [one.contactId]: event.target.value })} />
          <button type="button" disabled={cancel.isPending || !(reasons[one.contactId] ?? '').trim()}
            onClick={() => cancel.mutate({ contactId: one.contactId, reason: (reasons[one.contactId] ?? '').trim() })}>{t('Cancel')}</button>
        </span>}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>
}

/**
 * Following up money past due (docs/architecture/adr/ADR-113-overdue-follow-up.md): who owes it, broken promises first, when they
 * were last asked, and a reminder to print. Nothing is sent from here.
 */
export function CollectionsRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const at = `/projects/${encodeURIComponent(projectId)}/billing`
  const query = useOverdueCustomersQuery(projectId)
  const [openId, setOpenId] = useState<string | null>(null)
  return <div className="billing-route app-page">
    <Link to={`${at}/receivables`} className="ui-back-link">{t('Back to receivables')}</Link>
    <h1>{t('Overdue follow-up')}</h1>
    <p className="inspector-hint">{t('Customers with money past due. Write down each time you ask and what they promise; a promise not kept comes first.')}</p>
    {query.isPending && <p>{t('Loading...')}</p>}
    {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
    {query.data?.length === 0 && <p className="inspector-hint">{t('No customer has money past due.')}</p>}
    {query.data && query.data.length > 0 && <div className="ui-scroll-x"><table aria-label={t('Overdue follow-up')}>
      <thead><tr><th>{t('Customer')}</th><th className="num">{t('Past due')}</th><th className="num">{t('Invoices')}</th><th>{t('Oldest due date')}</th>
        <th>{t('Last asked')}</th><th>{t('Promise')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{query.data.map((one) => <Fragment key={one.partnerId}><tr>
        <td>{one.partnerName}</td><td className="num">{won(one.pastDueAmount)}</td><td className="num">{one.pastDueInvoices}</td>
        <td className="ui-nowrap-text">{one.oldestDueDate}</td>
        <td className="ui-nowrap-text">{one.lastContact ? `${one.lastContact.contactedOn} · ${methodText(one.lastContact.method)}` : t('Not yet')}</td>
        <td className={one.promiseBroken ? 'billing-late' : undefined}>{one.lastPromise ? promiseText(one.lastPromise) : '—'}
          {one.promiseBroken && ` · ${t('not kept')}`}</td>
        <td><span className="ui-cluster">
          <button type="button" aria-expanded={openId === one.partnerId} aria-label={t('Contacts with {name}', { name: one.partnerName })}
            onClick={() => setOpenId(openId === one.partnerId ? null : one.partnerId)}>{t('Ask records')}</button>
          <Link to={`${at}/collections/${encodeURIComponent(one.partnerId)}/reminder`}>{t('Reminder')}</Link>
        </span></td>
      </tr>{openId === one.partnerId && <tr><td colSpan={7}><Contacts projectId={projectId} customer={one} /></td></tr>}</Fragment>)}</tbody>
    </table></div>}
  </div>
}
