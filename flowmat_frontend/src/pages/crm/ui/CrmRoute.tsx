import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  useCrmActivitiesQuery,
  useCrmContactsQuery,
  useCrmFollowUpsQuery,
  useCrmMutations,
  useOpportunitiesQuery,
  type ActivityKind,
  type OpportunityDto,
  type OpportunityStage,
} from '../../../entities/crm/api/useCrm'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { usePartnersQuery } from '../../../entities/partner/api/usePartners'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../../billing/model/billingModel'
import { parseWon } from '../../billing/model/paymentModel'
import {
  dealLineForms, dealLinesPayload, EMPTY_DEAL_LINE, forecast, KINDS, kindText, overdue, parseProbability, pipeline, quoteLinesFrom, STAGES,
  stageText, suggestWon, type DealLineForm,
} from '../model/crmModel'
import './crm.css'

/**
 * CRM-lite (docs/architecture/adr/ADR-060-crm-lite.md): the deals being worked on by stage, what to do next, what happened with each
 * customer, and the people at them. A deal lists the items it is for and how likely it is (decision 8); the deals still open add up to
 * a forecast. A deal leads to a quote written on the sales screen with its lines, and linked back.
 */
export function CrmRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const opportunities = useOpportunitiesQuery(projectId)
  const [openId, setOpenId] = useState<string | null>(null)
  const open = (opportunities.data ?? []).find((one) => one.opportunityId === openId) ?? null
  const expected = forecast(opportunities.data ?? [])
  return <div className="crm-route app-page">
    <Link to="/" style={{ fontSize: 13, color: 'var(--accent)' }}>{t('Back to home')}</Link>
    <h1>{t('Customers and deals')}</h1>
    <p className="inspector-hint">{t('Keep each deal from first contact to a quote, what was said, and what to do next.')}</p>
    <div className="crm-layout">
      <div style={{ minWidth: 0, display: 'grid', gap: 16, alignContent: 'start' }}>
        <section aria-label={t('Pipeline')} className="crm-pipeline">
          {opportunities.isError && <p role="alert">{errorMessage(opportunities.error)}</p>}
          {opportunities.isSuccess && <p aria-label={t('Forecast')} className="crm-forecast">
            {t('Forecast of open deals: {amount} won', { amount: won(expected.amount) })}
            {expected.unjudged > 0 && <span> · {t('{count} with no probability', { count: expected.unjudged })}</span>}
          </p>}
          {pipeline(opportunities.data ?? []).map((column) => <section key={column.stage} aria-label={stageText(column.stage)} className="crm-stage">
            <h2>{stageText(column.stage)} <span>{column.items.length} · {won(column.amount)}
              {column.weighted > 0 ? ` · ${t('forecast {amount}', { amount: won(column.weighted) })}` : ''}</span></h2>
            {column.items.map((one) => <button key={one.opportunityId} type="button" className="crm-card"
              aria-pressed={one.opportunityId === openId} onClick={() => setOpenId(one.opportunityId)}>
              <strong>{one.opportunityNumber} {one.title}</strong>
              <span>{one.partnerName ?? '—'}{one.expectedAmount != null ? ` · ${won(one.expectedAmount)}` : ''}
                {one.probability != null ? ` · ${one.probability}%` : ''}</span>
              {one.orderNumber && <span>{one.orderNumber} · {orderStatusText(one.orderStatus)}</span>}
            </button>)}
          </section>)}
        </section>
        <FollowUps projectId={projectId} />
      </div>
      <div style={{ display: 'grid', gap: 16, alignContent: 'start' }}>
        {open ? <OpportunityPanel key={`${open.opportunityId}-${open.version}`} projectId={projectId} opportunity={open}
          onClose={() => setOpenId(null)} /> : <NewOpportunity projectId={projectId} onOpened={setOpenId} />}
        <Contacts projectId={projectId} />
      </div>
    </div>
  </div>
}

function orderStatusText(status: OpportunityDto['orderStatus']): string {
  return status === 'confirmed' ? t('Confirmed') : status === 'closed' ? t('Closed') : status === 'cancelled' ? t('Cancelled') : t('Quote')
}

function NewOpportunity({ projectId, onOpened }: { projectId: string; onOpened: (id: string) => void }) {
  const customers = (usePartnersQuery(projectId).data ?? []).filter((one) => one.customer && one.active)
  const { open } = useCrmMutations(projectId)
  const [form, setForm] = useState({ partnerId: '', title: '', amount: '', probability: '', closeOn: '' })
  const [problem, setProblem] = useState<string | null>(null)
  return <form aria-label={t('New deal')} style={{ display: 'grid', gap: 6 }} onSubmit={(event) => {
    event.preventDefault()
    const amount = form.amount.trim() ? parseWon(form.amount) : null
    if (!form.partnerId) return setProblem(t('Choose a customer.'))
    if (!form.title.trim()) return setProblem(t('Give the deal a title.'))
    if (form.amount.trim() && amount == null) return setProblem(t('The amount is whole won, more than 0.'))
    const probability = parseProbability(form.probability)
    if (probability === undefined) return setProblem(t('The probability is a whole percent from 0 to 100.'))
    setProblem(null)
    open.mutate({ partnerId: form.partnerId, title: form.title.trim(), stage: null, expectedAmount: amount, probability,
      expectedCloseOn: form.closeOn || null, lostReason: null, note: null }, { onSuccess: (made) => {
      setForm({ partnerId: '', title: '', amount: '', probability: '', closeOn: '' })
      onOpened(made.opportunityId)
    } })
  }}>
    <h2 style={{ margin: 0 }}>{t('New deal')}</h2>
    <label>{t('Customer')}<select value={form.partnerId} onChange={(event) => setForm({ ...form, partnerId: event.target.value })}>
      <option value="">{t('Choose a customer')}</option>
      {customers.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    <label>{t('Title')}<input value={form.title} maxLength={100} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
    <div style={{ display: 'flex', gap: 8 }}>
      <label>{t('Expected amount (won)')}<input inputMode="numeric" value={form.amount} maxLength={22}
        onChange={(event) => setForm({ ...form, amount: event.target.value })} /></label>
      <label>{t('Probability (%)')}<input inputMode="numeric" value={form.probability} maxLength={4}
        onChange={(event) => setForm({ ...form, probability: event.target.value })} /></label>
    </div>
    <label>{t('Expected close')}<input type="date" value={form.closeOn} onChange={(event) => setForm({ ...form, closeOn: event.target.value })} /></label>
    {(problem ?? (open.isError ? errorMessage(open.error) : null)) && <p role="alert">{problem ?? errorMessage(open.error)}</p>}
    <button type="submit" disabled={open.isPending}>{t('Add deal')}</button>
  </form>
}

function OpportunityPanel({ projectId, opportunity, onClose }: { projectId: string; opportunity: OpportunityDto; onClose: () => void }) {
  const { change, log } = useCrmMutations(projectId)
  const contacts = (useCrmContactsQuery(projectId).data ?? []).filter((one) => one.partnerId === opportunity.partnerId && one.active)
  const activities = (useCrmActivitiesQuery(projectId).data ?? []).filter((one) => one.opportunityId === opportunity.opportunityId)
  const [stage, setStage] = useState<OpportunityStage>(opportunity.stage)
  const [lostReason, setLostReason] = useState(opportunity.lostReason ?? '')
  const [entry, setEntry] = useState({ kind: 'call' as ActivityKind, happenedOn: localToday(new Date()), contactId: '', summary: '',
    nextStep: '', nextStepOn: '' })
  const [problem, setProblem] = useState<string | null>(null)
  const save = (next: OpportunityStage) => {
    if (next === 'lost' && !lostReason.trim()) return setProblem(t('Say why the deal was lost.'))
    setProblem(null)
    change.mutate({ opportunityId: opportunity.opportunityId, expectedVersion: opportunity.version, input: {
      partnerId: opportunity.partnerId, title: opportunity.title, stage: next, expectedAmount: opportunity.expectedAmount,
      probability: opportunity.probability, expectedCloseOn: opportunity.expectedCloseOn, lostReason: next === 'lost' ? lostReason.trim() : null, note: opportunity.note } })
  }
  const quoteLink = `/projects/${encodeURIComponent(projectId)}/sales?partner=${encodeURIComponent(opportunity.partnerId)}`
    + `&opportunity=${encodeURIComponent(opportunity.opportunityId)}`
  return <section aria-label={t('Deal {number}', { number: opportunity.opportunityNumber })} style={{ display: 'grid', gap: 8 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
      <h2 style={{ margin: 0 }}>{opportunity.opportunityNumber} {opportunity.title}</h2>
      <button type="button" onClick={onClose}>{t('Close')}</button>
    </div>
    <p style={{ margin: 0 }}>{opportunity.partnerName}{opportunity.expectedAmount != null ? ` · ${won(opportunity.expectedAmount)}` : ''}
      {opportunity.probability != null ? ` · ${opportunity.probability}%` : ''}
      {opportunity.weightedAmount != null ? ` · ${t('forecast {amount}', { amount: won(opportunity.weightedAmount) })}` : ''}
      {opportunity.expectedCloseOn ? ` · ${opportunity.expectedCloseOn}` : ''}</p>
    {opportunity.orderNumber
      ? <p role="note" style={{ margin: 0 }}>{t('Quote {number} · {status}', { number: opportunity.orderNumber, status: orderStatusText(opportunity.orderStatus) })}</p>
      : <Link to={quoteLink} state={{ quoteLines: quoteLinesFrom(opportunity) }}>{t('Write a quote')}</Link>}
    {suggestWon(opportunity) && <button type="button" disabled={change.isPending} onClick={() => save('won')}>{t('Close as won')}</button>}
    <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
      <label>{t('Stage')}<select value={stage} onChange={(event) => setStage(event.target.value as OpportunityStage)}>
        {STAGES.map((one) => <option key={one} value={one}>{stageText(one)}</option>)}
      </select></label>
      {stage === 'lost' && <label>{t('Why it was lost')}<input value={lostReason} maxLength={500} onChange={(event) => setLostReason(event.target.value)} /></label>}
      <button type="button" disabled={change.isPending || stage === opportunity.stage} onClick={() => save(stage)}>{t('Save stage')}</button>
    </div>
    {(problem ?? (change.isError ? errorMessage(change.error) : null)) && <p role="alert">{problem ?? errorMessage(change.error)}</p>}
    <DealLines projectId={projectId} opportunity={opportunity} />

    <form aria-label={t('Log an activity')} style={{ display: 'grid', gap: 6 }} onSubmit={(event) => {
      event.preventDefault()
      if (!entry.summary.trim()) return setProblem(t('Say what happened.'))
      setProblem(null)
      log.mutate({ partnerId: opportunity.partnerId, contactId: entry.contactId || null, opportunityId: opportunity.opportunityId,
        kind: entry.kind, happenedOn: entry.happenedOn, summary: entry.summary.trim(), nextStep: entry.nextStep.trim() || null,
        nextStepOn: entry.nextStep.trim() && entry.nextStepOn ? entry.nextStepOn : null },
      { onSuccess: () => setEntry({ ...entry, summary: '', nextStep: '', nextStepOn: '' }) })
    }}>
      <h3 style={{ margin: 0 }}>{t('Log an activity')}</h3>
      <div style={{ display: 'flex', gap: 8 }}>
        <label>{t('Kind')}<select value={entry.kind} onChange={(event) => setEntry({ ...entry, kind: event.target.value as ActivityKind })}>
          {KINDS.map((one) => <option key={one} value={one}>{kindText(one)}</option>)}
        </select></label>
        <label>{t('Date')}<input type="date" value={entry.happenedOn} onChange={(event) => setEntry({ ...entry, happenedOn: event.target.value })} /></label>
        <label>{t('Contact')}<select value={entry.contactId} onChange={(event) => setEntry({ ...entry, contactId: event.target.value })}>
          <option value="">{t('No one in particular')}</option>
          {contacts.map((one) => <option key={one.contactId} value={one.contactId}>{one.contactName}</option>)}
        </select></label>
      </div>
      <label>{t('What happened')}<input value={entry.summary} maxLength={500} onChange={(event) => setEntry({ ...entry, summary: event.target.value })} /></label>
      <div style={{ display: 'flex', gap: 8 }}>
        <label>{t('Next step')}<input value={entry.nextStep} maxLength={200} onChange={(event) => setEntry({ ...entry, nextStep: event.target.value })} /></label>
        <label>{t('By')}<input type="date" value={entry.nextStepOn} onChange={(event) => setEntry({ ...entry, nextStepOn: event.target.value })} /></label>
      </div>
      {log.isError && <p role="alert">{errorMessage(log.error)}</p>}
      <button type="submit" disabled={log.isPending}>{t('Log activity')}</button>
    </form>
    <ul aria-label={t('Activities')} className="crm-timeline">
      {activities.map((one) => <li key={one.activityId}>
        <strong>{one.happenedOn} · {kindText(one.kind)}</strong>{one.contactName ? ` · ${one.contactName}` : ''} — {one.summary}
        {one.nextStep && <span> → {one.nextStep}{one.nextStepOn ? ` (${one.nextStepOn})` : ''}{one.nextStepDone ? ` ✓` : ''}</span>}
      </li>)}
      {activities.length === 0 && <li className="inspector-hint">{t('Nothing logged for this deal yet.')}</li>}
    </ul>
  </section>
}

/** The items a deal is for and how likely it is (ADR-060 decision 8); with lines its amount is their total. */
function DealLines({ projectId, opportunity }: { projectId: string; opportunity: OpportunityDto }) {
  const { change } = useCrmMutations(projectId)
  const items = useItemsQuery(projectId).data ?? []
  const choosable = items.filter((item) => !item.itemStatus || item.itemStatus === 'active'
    || opportunity.lines.some((line) => line.itemId === item.itemId))
  const [lines, setLines] = useState<DealLineForm[]>(() => opportunity.lines.length ? dealLineForms(opportunity) : [{ ...EMPTY_DEAL_LINE }])
  const [probability, setProbability] = useState(opportunity.probability == null ? '' : String(opportunity.probability))
  const [problem, setProblem] = useState<string | null>(null)
  const edit = (at: number, patch: Partial<DealLineForm>) => setLines(lines.map((line, i) => (i === at ? { ...line, ...patch } : line)))
  return <form aria-label={t('Deal lines')} style={{ display: 'grid', gap: 6 }} onSubmit={(event) => {
    event.preventDefault()
    const payload = dealLinesPayload(lines)
    if (!payload.lines) return setProblem(payload.error)
    const chance = parseProbability(probability)
    if (chance === undefined) return setProblem(t('The probability is a whole percent from 0 to 100.'))
    setProblem(null)
    change.mutate({ opportunityId: opportunity.opportunityId, expectedVersion: opportunity.version, input: {
      partnerId: opportunity.partnerId, title: opportunity.title, stage: opportunity.stage,
      expectedAmount: payload.lines.length ? null : opportunity.expectedAmount, probability: chance,
      expectedCloseOn: opportunity.expectedCloseOn, lostReason: opportunity.lostReason, note: opportunity.note, lines: payload.lines } })
  }}>
    <h3 style={{ margin: 0 }}>{t('Items and probability')}</h3>
    <table className="crm-lines">
      <thead><tr><th>{t('Item')}</th><th>{t('Quantity')}</th><th>{t('Unit price')}</th><th /></tr></thead>
      <tbody>{lines.map((line, at) => <tr key={at}>
        <td><select aria-label={t('Deal line {n} item', { n: at + 1 })} value={line.itemId} onChange={(event) => edit(at, { itemId: event.target.value })}>
          <option value="">{t('Choose an item')}</option>
          {choosable.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} {item.itemName}</option>)}
        </select></td>
        <td><input aria-label={t('Deal line {n} quantity', { n: at + 1 })} inputMode="decimal" value={line.quantity} maxLength={20}
          onChange={(event) => edit(at, { quantity: event.target.value })} /></td>
        <td><input aria-label={t('Deal line {n} unit price', { n: at + 1 })} inputMode="decimal" value={line.unitPrice} maxLength={20}
          onChange={(event) => edit(at, { unitPrice: event.target.value })} /></td>
        <td><button type="button" aria-label={t('Remove deal line {n}', { n: at + 1 })}
          onClick={() => setLines(lines.length > 1 ? lines.filter((_, i) => i !== at) : [{ ...EMPTY_DEAL_LINE }])}>×</button></td>
      </tr>)}</tbody>
    </table>
    <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap' }}>
      <button type="button" disabled={lines.length >= 200} onClick={() => setLines([...lines, { ...EMPTY_DEAL_LINE }])}>{t('Add a line')}</button>
      <label>{t('Probability (%)')}<input inputMode="numeric" value={probability} maxLength={4}
        onChange={(event) => setProbability(event.target.value)} /></label>
      <button type="submit" disabled={change.isPending}>{t('Save items')}</button>
    </div>
    {(problem ?? (change.isError ? errorMessage(change.error) : null)) && <p role="alert">{problem ?? errorMessage(change.error)}</p>}
  </form>
}

function FollowUps({ projectId }: { projectId: string }) {
  const query = useCrmFollowUpsQuery(projectId)
  const { done } = useCrmMutations(projectId)
  const today = localToday(new Date())
  const rows = query.data ?? []
  return <section aria-label={t('Next steps')}>
    <h2 style={{ margin: 0 }}>{t('Next steps')}</h2>
    {query.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('Nothing to follow up.')}</p>}
    <ul className="crm-timeline">{rows.map((one) => <li key={one.activityId} className={overdue(one.nextStepOn, today) ? 'crm-overdue' : undefined}>
      <strong>{one.nextStepOn ?? t('No date')}</strong> · {one.partnerName}{one.opportunityNumber ? ` · ${one.opportunityNumber}` : ''} — {one.nextStep}
      <button type="button" disabled={done.isPending} onClick={() => done.mutate(one.activityId)}>{t('Done')}</button>
    </li>)}</ul>
  </section>
}

function Contacts({ projectId }: { projectId: string }) {
  const partners = (usePartnersQuery(projectId).data ?? []).filter((one) => one.active)
  const contacts = useCrmContactsQuery(projectId).data ?? []
  const { addContact } = useCrmMutations(projectId)
  const [partnerId, setPartnerId] = useState('')
  const [form, setForm] = useState({ contactName: '', jobTitle: '', phone: '', email: '' })
  const shown = contacts.filter((one) => one.partnerId === partnerId)
  return <section aria-label={t('Contacts')} style={{ display: 'grid', gap: 6 }}>
    <h2 style={{ margin: 0 }}>{t('Contacts')}</h2>
    <label>{t('Partner')}<select value={partnerId} onChange={(event) => setPartnerId(event.target.value)}>
      <option value="">{t('Choose a partner')}</option>
      {partners.map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
    </select></label>
    {partnerId && <ul aria-label={t('Contact list')} className="crm-timeline">
      {shown.map((one) => <li key={one.contactId} style={{ color: one.active ? undefined : '#6b7280' }}>
        <strong>{one.contactName}</strong>{one.jobTitle ? ` · ${one.jobTitle}` : ''}{one.phone ? ` · ${one.phone}` : ''}{one.email ? ` · ${one.email}` : ''}
      </li>)}
      {shown.length === 0 && <li className="inspector-hint">{t('No contacts at this partner yet.')}</li>}
    </ul>}
    {partnerId && <form aria-label={t('Add a contact')} style={{ display: 'grid', gap: 6 }} onSubmit={(event) => {
      event.preventDefault()
      addContact.mutate({ partnerId, contactName: form.contactName.trim(), jobTitle: form.jobTitle.trim() || null,
        phone: form.phone.trim() || null, email: form.email.trim() || null, note: null, active: null },
      { onSuccess: () => setForm({ contactName: '', jobTitle: '', phone: '', email: '' }) })
    }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <label>{t('Name')}<input value={form.contactName} maxLength={50} required onChange={(event) => setForm({ ...form, contactName: event.target.value })} /></label>
        <label>{t('Job title')}<input value={form.jobTitle} maxLength={50} onChange={(event) => setForm({ ...form, jobTitle: event.target.value })} /></label>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <label>{t('Phone')}<input value={form.phone} maxLength={30} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
        <label>{t('E-mail')}<input value={form.email} maxLength={100} onChange={(event) => setForm({ ...form, email: event.target.value })} /></label>
      </div>
      {addContact.isError && <p role="alert">{errorMessage(addContact.error)}</p>}
      <button type="submit" disabled={addContact.isPending}>{t('Add contact')}</button>
    </form>}
  </section>
}
