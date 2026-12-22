import { useState } from 'react'
import { useLotRecallQuery, useRecallQuarantineMutation } from '../../../entities/inventory/api/useLots'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { LotDto } from '../../../shared/types/api'
import { recallCsv, recallTotals } from '../model/recallModel'
import { t } from '../../../shared/i18n/t'

const cell = { padding: '3px 6px' } as const
const num = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' } as const

/**
 * Recall from a suspect LOT (docs/domain/lot-recall.md): every LOT made from it, where their stock is and what already
 * left through issues, and holding them all at once. Loaded only when opened.
 */
export function LotRecall({ projectId, lot }: { projectId: string; lot: LotDto }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const recallQuery = useLotRecallQuery(projectId, lot.lotId, open)
  const quarantineMutation = useRecallQuarantineMutation(projectId)
  const lines = recallQuery.data?.lots ?? []
  const totals = recallTotals(lines)
  const toHold = lines.filter((line) => line.lotStatus !== 'quarantined' && line.lotStatus !== 'closed').length

  function download() {
    const url = URL.createObjectURL(new Blob([recallCsv(lines)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `recall-${lot.lotNo}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section aria-label={t('LOT recall')} className="ui-section--divided ui-small">
      {!open ? (
        <button type="button" onClick={() => setOpen(true)}>
          {t('Recall report')}
        </button>
      ) : (
        <>
          <h4 className="ui-mb4">{t('Recall from {lot}', { lot: lot.lotNo })}</h4>
          {recallQuery.isError && <p className="ui-danger ui-caption">{errorMessage(recallQuery.error, 'Failed to trace the LOT.')}</p>}
          {recallQuery.data && (
            <p aria-label={t('Recall summary')} className="ui-mb6 ui-caption">
              {t(totals.lots === 1 ? '{count} LOT' : '{count} LOTs', { count: totals.lots })} · {t('{count} still holding stock', { count: totals.holding })} ·{' '}
              <span style={{ color: totals.shipped ? 'var(--danger)' : undefined }}>{t('{count} already sent some out', { count: totals.shipped })}</span> ·{' '}
              {t('{count} quarantined', { count: totals.quarantined })}
            </p>
          )}
          {lines.length > 0 && (
            <table aria-label={t('Recall list')} data-width="full" data-size="caption">
              <tbody>
                {lines.map((line) => (
                  <tr key={line.lotId} className="ui-row">
                    <td style={{ ...cell, paddingLeft: 6 + line.depth * 12 }}>
                      <code>{line.lotNo}</code> {line.itemCode}
                    </td>
                    <td style={{ ...cell, color: line.lotStatus === 'quarantined' ? 'var(--warning)' : undefined }}>{line.lotStatus}</td>
                    <td style={num} title={line.places.join(', ')}>
                      {formatQty(line.onHand)} {line.unit ?? ''}
                    </td>
                    <td style={{ ...num, color: line.issued ? 'var(--danger)' : undefined }} title={t('Issued, not reversed')}>
                      {line.issued ? `out ${formatQty(line.issued)}` : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {recallQuery.data && (
            <div className="ui-stack--snug ui-follow">
              <div className="ui-action-row">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('reason, e.g. supplier recall')} aria-label={t('Recall reason')} />
                <button
                  type="button"
                  disabled={toHold === 0 || !reason.trim() || quarantineMutation.isPending}
                  onClick={() => {
                    if (window.confirm(`Quarantine ${toHold} LOT${toHold === 1 ? '' : 's'}? They can no longer be used or issued until released.`)) {
                      quarantineMutation.mutate({ lotId: lot.lotId, reason: reason.trim() })
                    }
                  }}
                >
                  {t('Quarantine all ({count})', { count: toHold })}
                </button>
                <button type="button" disabled={lines.length === 0} onClick={download}>
                  {t('Download CSV')}
                </button>
              </div>
              {quarantineMutation.isError && (
                <p role="alert" className="ui-danger ui-caption ui-flush">
                  {errorMessage(quarantineMutation.error, 'The LOTs could not be quarantined.')}
                </p>
              )}
              {quarantineMutation.data && (
                <p role="status" className="ui-success ui-caption ui-flush">
                  {t('Quarantined {count}', { count: quarantineMutation.data.quarantined.length })}
                  {quarantineMutation.data.skipped.length > 0 &&
                    `; ${t('left')} ${quarantineMutation.data.skipped.map((skip) => `${skip.lotNo} (${skip.reason})`).join(', ')}`}
                  .
                </p>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
