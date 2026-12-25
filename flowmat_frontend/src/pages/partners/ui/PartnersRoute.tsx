import { useState, type FormEvent, useRef } from 'react'
import { Link, useParams } from 'react-router-dom'
import { usePartnerMutations, usePartnersQuery, type PartnerDto } from '../../../entities/partner/api/usePartners'
import { isBelowList, showForm, showRow } from '../../../shared/ui/stackedForm'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import {
  EMPTY_PARTNER_FILTER,
  EMPTY_PARTNER_FORM,
  filterPartners,
  partnerForm,
  partnerPayload,
  roleText,
  type PartnerFilter,
  type PartnerForm,
} from '../model/partnerModel'
import { PartnerCsvPanel } from './PartnerCsvPanel'
import './partners.css'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { EmptyState, LoadingState } from '../../../shared/ui/States'

type TextField = Exclude<keyof PartnerForm, 'customer' | 'supplier' | 'active'>

/** The optional fields, in the form's order; labels are read at render so they follow the language. */
function fields(): { field: TextField; label: string; maxLength: number; placeholder?: string; inputMode?: 'tel' | 'email' | 'numeric' }[] {
  return [
    { field: 'partnerCode', label: t('Code'), maxLength: 30 },
    { field: 'businessNumber', label: t('Business number'), maxLength: 12, placeholder: '123-45-67890', inputMode: 'numeric' },
    { field: 'representative', label: t('Representative'), maxLength: 50 },
    { field: 'contactName', label: t('Contact person'), maxLength: 50 },
    { field: 'phone', label: t('Phone'), maxLength: 30, inputMode: 'tel' },
    { field: 'email', label: t('E-mail'), maxLength: 100, inputMode: 'email' },
    { field: 'address', label: t('Address'), maxLength: 200 },
    { field: 'paymentTermsDays', label: t('Payment terms (days)'), maxLength: 3, inputMode: 'numeric' },
    { field: 'creditLimit', label: t('Credit limit (won)'), maxLength: 17, placeholder: t('No limit'), inputMode: 'numeric' },
    { field: 'note', label: t('Note'), maxLength: 500 },
  ]
}

/**
 * The customers and suppliers a project deals with, in one list (docs/architecture/adr/ADR-051-partner.md). A partner is a
 * customer, a supplier or both; it is switched off, never deleted. Quotes, orders and invoices name partners from here.
 */
export function PartnersRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const query = usePartnersQuery(projectId)
  const { create, update } = usePartnerMutations(projectId)
  const [filter, setFilter] = useState<PartnerFilter>(EMPTY_PARTNER_FILTER)
  const [editing, setEditing] = useState<PartnerDto | null>(null)
  const [form, setForm] = useState<PartnerForm>(EMPTY_PARTNER_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const all = query.data ?? []
  // Stacked (a phone), the form is below the list: the screen goes to it and back (shared/ui/stackedForm.ts).
  const listRef = useRef<HTMLElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const shown = filterPartners(all, filter)
  const saveError = formError
    ?? (create.isError ? errorMessage(create.error) : null)
    ?? (update.isError ? errorMessage(update.error) : null)

  function start(one: PartnerDto | null) {
    setEditing(one)
    setForm(one ? partnerForm(one) : EMPTY_PARTNER_FORM)
    setFormError(null)
    create.reset()
    update.reset()
  }

  /** Chosen from the list: the form shows it, wherever the form stands. */
  function choose(one: PartnerDto | null) {
    start(one)
    showForm(formRef.current)
  }

  /** Done with the form; stacked, back to the row it was about. */
  function finish(partnerId: string) {
    const stacked = formRef.current !== null && isBelowList(formRef.current)
    start(null)
    if (stacked) showRow(listRef.current, partnerId)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const payload = partnerPayload(form)
    setFormError(payload.error)
    if (!payload.input) return
    if (editing) {
      update.mutate({ partnerId: editing.partnerId, input: payload.input, active: form.active, expectedVersion: editing.version },
        { onSuccess: () => finish(editing.partnerId) })
    } else create.mutate(payload.input, { onSuccess: (made) => finish(made.partnerId) })
  }

  return <div className="partners-route app-page">
    <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
    <h1>{t('Partners')}</h1>
    <p className="inspector-hint">{t('The customers you sell to and the suppliers you buy from, in one list. A partner can be both.')}</p>
    <PartnerCsvPanel projectId={projectId} partners={all} />
    <div className="partners-layout" data-list-form="760">
      <section ref={listRef} aria-label={t('Partner list')} className="ui-scroll-x">
        <button type="button" data-stacked-only onClick={() => choose(null)}>{t('New partner')}</button>
        <div className="ui-toolbar-end ui-mb2">
          <label>{t('Search')}<input type="search" value={filter.search} placeholder={t('name, code, contact or number')}
            onChange={(event) => setFilter({ ...filter, search: event.target.value })} /></label>
          <label>{t('Role')}<select value={filter.role}
            onChange={(event) => setFilter({ ...filter, role: event.target.value as PartnerFilter['role'] })}>
            <option value="">{t('All')}</option>
            <option value="customer">{t('Customers')}</option>
            <option value="supplier">{t('Suppliers')}</option>
          </select></label>
          <label><input type="checkbox" checked={filter.showInactive}
            onChange={(event) => setFilter({ ...filter, showInactive: event.target.checked })} /> {t('Show switched-off partners')}</label>
        </div>
        {query.isPending && <LoadingState message={t('Loading partners...')} />}
        {query.isError && <p role="alert">{errorMessage(query.error, t('Could not load the partners.'))}</p>}
        {query.isSuccess && all.length === 0 && <EmptyState message={t('No partners yet. Add the first one.')} />}
        {/* With nothing typed or chosen there is no filter to clear: what is left out is switched off. */}
        {query.isSuccess && all.length > 0 && shown.length === 0 && (filter.showInactive || filter.search.trim() || filter.role !== EMPTY_PARTNER_FILTER.role
          ? <EmptyState message={t('No partner matches.')}>
            <button type="button" onClick={() => setFilter(EMPTY_PARTNER_FILTER)}>{t('Clear the filter')}</button>
          </EmptyState>
          : <EmptyState message={t('Every partner is switched off.')}>
            <button type="button" onClick={() => setFilter({ ...filter, showInactive: true })}>{t('Show switched-off partners')}</button>
          </EmptyState>)}
        {shown.length > 0 && <table aria-label={t('Partners')} data-width="full" data-align="left">
          <thead><tr>
            <th>{t('Code')}</th><th>{t('Name')}</th><th>{t('Role')}</th><th>{t('Business number')}</th>
            <th>{t('Contact person')}</th><th>{t('Phone')}</th><th>{t('Status')}</th>
          </tr></thead>
          <tbody>{shown.map((one) => <tr key={one.partnerId} data-row={one.partnerId} className={one.active ? undefined : 'is-off'}>
            <td className="ui-nowrap-text">{one.partnerCode ?? '—'}</td>
            <td><button type="button" data-tone="link" aria-label={t('Edit {name}', { name: one.partnerName })}
              onClick={() => choose(one)}>{one.partnerName}</button></td>
            <td>{roleText(one)}</td>
            <td>{one.businessNumber ?? '—'}</td>
            <td>{one.contactName ?? '—'}</td>
            <td>{one.phone ?? '—'}</td>
            <td><StatusMark tone={one.active ? 'good' : 'off'}>{one.active ? t('active') : t('switched off')}</StatusMark></td>
          </tr>)}</tbody>
        </table>}
      </section>

      <form ref={formRef} onSubmit={submit} aria-label={editing ? t('Edit partner {name}', { name: editing.partnerName }) : t('New partner')}
        className="ui-stack ui-page--start">
        <h2 className="ui-flush">{editing ? t('Edit {name}', { name: editing.partnerName }) : t('New partner')}</h2>
        <label>{t('Name')}<input value={form.partnerName} maxLength={100}
          onChange={(event) => setForm({ ...form, partnerName: event.target.value })} /></label>
        <fieldset className="ui-flex-12">
          <legend>{t('Role')}</legend>
          <label><input type="checkbox" checked={form.customer}
            onChange={(event) => setForm({ ...form, customer: event.target.checked })} /> {t('Customer')}</label>
          <label><input type="checkbox" checked={form.supplier}
            onChange={(event) => setForm({ ...form, supplier: event.target.checked })} /> {t('Supplier')}</label>
        </fieldset>
        {fields().map(({ field, label, maxLength, placeholder, inputMode }) =>
          <label key={field}>{label}<input value={form[field]} maxLength={maxLength} placeholder={placeholder} inputMode={inputMode}
            onChange={(event) => setForm({ ...form, [field]: event.target.value })} /></label>)}
        {editing && <label><input type="checkbox" checked={form.active}
          onChange={(event) => setForm({ ...form, active: event.target.checked })} /> {t('Active')}</label>}
        {saveError && <p role="alert">{saveError}</p>}
        <button type="submit" disabled={create.isPending || update.isPending}>{editing ? t('Save partner') : t('Add partner')}</button>
        {editing && <button type="button" onClick={() => finish(editing.partnerId)}>{t('Stop editing')}</button>}
      </form>
    </div>
  </div>
}
