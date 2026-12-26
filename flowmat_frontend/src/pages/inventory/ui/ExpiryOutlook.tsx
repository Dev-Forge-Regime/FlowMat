import { useState } from 'react'
import { useExpiredWriteOffMutation, type ExpiredWriteOffInput } from '../../../entities/inventory/api/useExpiredWriteOffMutation'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ExpiredWriteOffDto, LotDto } from '../../../shared/types/api'
import { useLotExpiryOutlookQuery, type LotExpiryOutlookDto } from '../../../entities/inventory/api/useLots'
import { t } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

const NOTHING: LotExpiryOutlookDto = { expired: [], weeks: [], later: 0 }

/**
 * When LOTs that still hold stock run out (docs/domain/lot-expiry.md "만료 전망"): already expired, then week by week for
 * the next eight weeks, soonest first within each week, so the ones to use first are easy to find. A LOT opens its
 * detail. Hidden when no LOT with stock has an expiry date. The server sorts them out, on the project's calendar.
 */
export function ExpiryOutlook({
  projectId,
  itemLabel,
  onOpen,
}: {
  projectId: string
  itemLabel: (itemId: string) => string
  onOpen: (lotId: string) => void
}) {
  const query = useLotExpiryOutlookQuery(projectId)
  const outlook = query.data ?? NOTHING
  const operation = useWriteOff(projectId, outlook.expired)
  const hasOperation = operation.done !== null || operation.writeOff.isPending || operation.writeOff.isError
  if (query.isError && !query.data && !hasOperation) {
    return <p role="alert" className="ui-danger ui-caption">{errorMessage(query.error, t('Could not load the expiry outlook.'))}</p>
  }
  const soon = outlook.weeks.reduce((sum, week) => sum + week.lots.length, 0)
  if (outlook.expired.length === 0 && soon === 0 && outlook.later === 0 && !hasOperation) return null

  const lotButton = (lot: LotDto) => (
    <button
      key={lot.lotId}
      type="button"
      onClick={() => onOpen(lot.lotId)}
      title={t('{itemId} · {quantityOnHand} on hand', { itemId: itemLabel(lot.itemId), quantityOnHand: formatQty(lot.quantityOnHand) })}
      data-act="pick"
    >
      {lot.lotNo} ({lot.expiryDate})
    </button>
  )

  return (
    <details aria-label={t('Expiry outlook')} className="ui-fold ui-caption" open={outlook.expired.length > 0 || hasOperation}>
      <summary className="ui-click">
        {t('Expiry outlook:')}{' '}
        <span style={{ color: outlook.expired.length ? 'var(--danger)' : undefined }}>{t('{count} expired with stock', { count: outlook.expired.length })}</span>, {t('{soon} within {weeks} weeks, {later} later', { soon, weeks: outlook.weeks.length, later: outlook.later })}
      </summary>
      <table data-gap="above-snug">
        <tbody>
          {outlook.expired.length > 0 && (
            <tr className="ui-row">
              <td className="inv-cell-dense inv-cell-top ui-danger ui-nowrap-text">{t('expired')}</td>
              <td className="inv-cell-dense inv-cell-top">{outlook.expired.map(lotButton)}</td>
            </tr>
          )}
          {outlook.weeks
            .filter((week) => week.lots.length > 0)
            .map((week) => (
              <tr key={week.from} className="ui-row">
                <td className="inv-cell-dense inv-cell-top ui-nowrap-text ui-dim8">
                  {week.from} – {week.to}
                </td>
                <td className="inv-cell-dense inv-cell-top">{week.lots.map(lotButton)}</td>
              </tr>
            ))}
        </tbody>
      </table>
      <ExpiredWriteOff operation={operation} expiredCount={outlook.expired.length} />
    </details>
  )
}

/** State stays mounted in the outlook even when refreshing the LOTs removes every expired row. */
function useWriteOff(projectId: string, expired: LotDto[]) {
  const writeOff = useExpiredWriteOffMutation(projectId)
  const [closeLots, setCloseLots] = useState(false)
  const [submitted, setSubmitted] = useState<ExpiredWriteOffInput | null>(null)
  const [done, setDone] = useState<ExpiredWriteOffDto | null>(null)
  const status = errorStatus(writeOff.error)
  const unconfirmed = writeOff.isError && (status === null || status >= 500)

  async function submit() {
    if (writeOff.isPending) return
    // A retry confirms the previous operation; newly expired LOTs must never silently become its new targets.
    const input = unconfirmed ? submitted : { lotIds: expired.map((lot) => lot.lotId), closeLots, note: 'Expired stock written off' }
    if (!input || !input.lotIds?.length) return
    if (!unconfirmed && !await askConfirm({
      message: t(input.lotIds.length === 1 ? 'Write off the stock of {count} expired LOT? It leaves as an issue.'
        : 'Write off the stock of {count} expired LOTs? It leaves as an issue.', { count: input.lotIds.length }),
      action: t('Write off stock'), danger: true,
    })) return
    setSubmitted(input)
    setDone(null)
    writeOff.mutate(input, { onSuccess: setDone })
  }

  function clear() {
    setDone(null)
    setSubmitted(null)
    writeOff.reset()
  }

  return { writeOff, closeLots, setCloseLots, done, unconfirmed, submit, clear }
}

/** A receipt or unconfirmed operation stays visible until the user has acknowledged and cleared it. */
function ExpiredWriteOff({ operation, expiredCount }: { operation: ReturnType<typeof useWriteOff>; expiredCount: number }) {
  const { writeOff, closeLots, setCloseLots, done, unconfirmed, submit, clear } = operation
  return (
    <div className="ui-field ui-follow" aria-busy={writeOff.isPending}>
      {(expiredCount > 0 || writeOff.isPending || unconfirmed) && (
        <div className="ui-wrap-row">
          <button type="button" data-act="tiny" disabled={writeOff.isPending} onClick={submit}>
            {writeOff.isPending ? t('Writing off...') : unconfirmed ? t('Retry write-off') : t('Write off expired stock ({expiredCount})', { expiredCount })}
          </button>
          <label className="ui-check-tight">
            <input type="checkbox" checked={closeLots} disabled={writeOff.isPending || unconfirmed} onChange={(e) => setCloseLots(e.target.checked)} />
            {t('close the LOTs afterwards (owner)')}
          </label>
        </div>
      )}
      {done && (
        <p role="status" className="ui-flush ui-success">
          {t('Wrote off {lots}', { lots: done.lines.map((line) => `LOT ${line.lotNo} ${formatQty(line.writtenOff)} ${line.unit ?? ''}${line.closed ? ` (${t('closed')})` : ''}`).join(', ') })}
          {' '}· {t('value {value}', { value: formatQty(done.value) })}{done.valueComplete ? '' : ` ${t('(some items have no unit cost)')}`}
          {done.lines.some((line) => line.note) && (
            <span className="ui-warning">
              {' '}· {t('kept: {lots}', { lots: done.lines.filter((line) => line.note).map((line) => `LOT ${line.lotNo}: ${line.note}`).join('; ') })}
            </span>
          )}
        </p>
      )}
      {writeOff.isError && <p role="alert" className="ui-flush ui-danger">{errorMessage(writeOff.error, 'The write-off could not be confirmed.')}</p>}
      {unconfirmed && <p role="status" className="inspector-hint ui-flush">{t('The write-off result is unconfirmed. Retry write-off confirms the original LOTs; newly expired LOTs are left alone.')}</p>}
      {(done || writeOff.isError) && !writeOff.isPending && !unconfirmed && (
        <button type="button" data-act="tiny" data-align="start" onClick={clear}>{t('Clear write-off result')}</button>
      )}
    </div>
  )
}
