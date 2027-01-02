import { useState } from 'react'
import { useSalesOrderMutations, type SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { dateChangeText, dueDatesForm, movedDates, type DueDatesForm } from '../model/dueDateModel'

/**
 * Moves the due dates of a confirmed order with a reason, and lists what moved (docs/architecture/adr/ADR-120-order-line-due-dates.md).
 * `onMoved` gets the order as it is after it.
 */
export function DueDatesPanel({ projectId, order, onMoved }: { projectId: string; order: SalesOrderDto; onMoved: (order: SalesOrderDto) => void }) {
  const { changeDueDates } = useSalesOrderMutations(projectId)
  const [form, setForm] = useState<DueDatesForm | null>(null)
  const changes = order.dateChanges ?? []
  const moved = form && movedDates(order, form)

  function save() {
    if (!form || !moved) return
    changeDueDates.mutate({ salesOrderId: order.salesOrderId, expectedVersion: order.version, reason: form.reason.trim(), ...moved },
      { onSuccess: (next) => { setForm(null); onMoved(next) } })
  }

  return <section aria-label={t('Due dates')} className="ui-stack--snug ui-subsection">
    <h3 className="ui-flush">{t('Due dates')}</h3>
    {!form && order.status === 'confirmed' && <button type="button" data-align="start"
      onClick={() => { changeDueDates.reset(); setForm(dueDatesForm(order)) }}>{t('Change due dates')}</button>}
    {form && <>
      <label>{t("Order's due date")}<input type="date" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></label>
      {order.lines.filter((line) => form.lines[line.lineId] !== undefined).map((line) => <label key={line.lineId}>
        {t('Line {n} · {item}', { n: line.lineNo, item: line.itemCode })}
        <input type="date" value={form.lines[line.lineId]}
          onChange={(event) => setForm({ ...form, lines: { ...form.lines, [line.lineId]: event.target.value } })} /></label>)}
      <p className="inspector-hint ui-flush">{t("A line without a date follows the order's. Work orders already made keep their dates.")}</p>
      <div className="ui-reason">
        <label>{t('Reason to move the dates')}<input value={form.reason} maxLength={500}
          onChange={(event) => setForm({ ...form, reason: event.target.value })} /></label>
        <button type="button" disabled={!moved || !form.reason.trim() || changeDueDates.isPending} onClick={save}>{t('Save due dates')}</button>
        <button type="button" disabled={changeDueDates.isPending} onClick={() => setForm(null)}>{t('Cancel')}</button>
      </div>
      {changeDueDates.isError && <p role="alert">{errorMessage(changeDueDates.error)}</p>}
    </>}
    {changes.length > 0 && <ul aria-label={t('Due date changes')} className="ui-list ui-loose ui-caption">
      {changes.map((one) => <li key={one.changeId}>{one.changedAt.slice(0, 10)} · {dateChangeText(one)}</li>)}</ul>}
  </section>
}
