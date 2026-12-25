import { useState, type FormEvent } from 'react'
import { useFefoIssueMutation } from '../../../entities/inventory/api/useFefoIssueMutation'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { FefoIssueDto, ItemDto } from '../../../shared/types/api'
import { nameOf, t } from '../../../shared/i18n/t'

/**
 * Issues or reserves a quantity of a LOT-tracked item from the LOTs that expire first, over as many stock records as it
 * takes (docs/domain/lot-expiry.md "재고 출고 나눠 하기"). Hidden when no item tracks LOTs.
 */
export function FefoIssuePanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const issue = useFefoIssueMutation(projectId)
  const [action, setAction] = useState<'issue' | 'reserve'>('issue')
  const [itemId, setItemId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [result, setResult] = useState<FefoIssueDto | null>(null)
  const tracked = items.filter((item) => item.lotManageYn === 'Y')
  if (tracked.length === 0) return null

  function submit(event: FormEvent) {
    event.preventDefault()
    if (issue.isPending) return
    setResult(null)
    issue.mutate(
      { itemId, quantity: Number(quantity), note: note.trim() || undefined, action },
      {
        onSuccess: (done) => {
          setResult(done)
          setQuantity('')
          setNote('')
        },
      },
    )
  }

  const reserving = action === 'reserve'
  const failureStatus = errorStatus(issue.error)
  return (
    <details aria-label={t('Issue by item')} className="ui-callout ui-callout--fold ui-small">
      <summary className="ui-click">{t('Issue or reserve by item, first-expiring LOT first')}</summary>
      <form onSubmit={submit} aria-busy={issue.isPending} className="ui-toolbar-end ui-follow ui-caption">
        <label className="ui-field">
          <span>{t('Action')}</span>
          <select disabled={issue.isPending} value={action} onChange={(e) => setAction(e.target.value === 'reserve' ? 'reserve' : 'issue')}>
            <option value="issue">{t('Issue')}</option>
            <option value="reserve">{t('Reserve')}</option>
          </select>
        </label>
        <label className="ui-field">
          <span>{t('Item')}</span>
          <select disabled={issue.isPending} value={itemId} onChange={(e) => setItemId(e.target.value)} required>
            <option value="" disabled>{t('Select item')}</option>
            {tracked.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
          </select>
        </label>
        <label className="ui-field">
          <span>{t('Quantity')}</span>
          <input disabled={issue.isPending} type="number" min="0" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} required data-width="short" />
        </label>
        <label className="ui-field ui-field--fill">
          <span>{t('Note')}</span>
          <input disabled={issue.isPending} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. order 42')} />
        </label>
        <button type="submit" disabled={issue.isPending || !itemId || !(Number(quantity) > 0)}>
          {issue.isPending ? (reserving ? t('Reserving...') : t('Issuing...')) : reserving ? t('Reserve') : t('Issue')}
        </button>
      </form>
      <p className="inspector-hint ui-flush ui-follow--snug">
        {t('In the item\'s own unit, from stock that is not already reserved. Expired, closed and quarantined stock is left alone; if the rest is not enough, nothing moves.')}
        {reserving && ' ' + t('Reserved stock stays on hand; reverse a line in the ledger to let it go.')}
      </p>
      {result && (
        <p role="status" className="ui-success ui-caption ui-flush ui-follow--snug">
          {result.action === 'reserve' ? t('Reserved') : nameOf('stockMovement', 'Issued')} {formatQty(result.quantity)} {result.unit ?? ''}:{' '}
          {result.lines
            .map((line) =>
              result.action === 'reserve'
                ? `LOT ${line.lotNo ?? line.lotId} ${formatQty(line.quantity)} (${line.location ?? 'no location'}, ${formatQty(line.reservedAfter)} of ${formatQty(line.quantityAfter)} reserved)`
                : `LOT ${line.lotNo ?? line.lotId} ${formatQty(line.quantity)} (${line.location ?? 'no location'}, ${formatQty(line.quantityAfter)} left)`,
            )
            .join('; ')}
        </p>
      )}
      {issue.isError && (
        <p role="alert" className="ui-danger ui-caption ui-flush ui-follow--snug">
          {errorMessage(issue.error, reserving ? 'The reservation was refused.' : 'The issue was refused.')}
        </p>
      )}
      {issue.isError && (failureStatus === null || failureStatus >= 500) && (
        <p className="inspector-hint ui-flush ui-follow--snug">
          {t('The result is unconfirmed. Retry with the same values before changing or leaving this page.')}
        </p>
      )}
    </details>
  )
}
