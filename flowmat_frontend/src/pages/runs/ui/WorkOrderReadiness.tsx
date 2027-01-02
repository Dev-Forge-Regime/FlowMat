import { useWorkOrderReadinessQuery } from '../../../entities/production/api/useWorkOrderReadiness'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ReadinessCheckStatus, WorkOrderReadinessDto } from '../../../shared/types/api'
import { orderedChecks, readinessHeadline, subAssemblyToMake } from '../model/readinessModel'
import { checkText } from '../model/checkText'
import { t } from '../../../shared/i18n/t'

type Material = WorkOrderReadinessDto['materials'][number]

const MARK: Record<ReadinessCheckStatus, { symbol: string; color: string; label: string }> = {
  fail: { symbol: '✕', color: 'var(--danger)', label: 'problem' },
  warn: { symbol: '!', color: 'var(--warning)', label: 'warning' },
  ok: { symbol: '✓', color: 'var(--success)', label: 'ok' },
}

/**
 * Whether a work order can run now: status, workflow, BOM and the materials for what is still to produce
 * (docs/domain/work-order-readiness.md). Checking reserves nothing; stock can change before the run starts. A short
 * material with its own approved BOM (a sub-assembly, docs/domain/multi-level-bom.md) offers a work order for what open
 * orders do not already make.
 */
export function WorkOrderReadiness({ workOrderId, makeable, planned, onMake }: {
  workOrderId: string
  /** Items with their own approved BOM. */
  makeable?: Set<string>
  /** What other open work orders will still make of each item. */
  planned?: Map<string, number>
  onMake?: (material: Material, quantity: number) => void
}) {
  const query = useWorkOrderReadinessQuery(workOrderId, true)
  const readiness = query.data
  const making = Boolean(makeable && onMake)

  function makeCell(material: Material) {
    if (!makeable?.has(material.itemId)) return '-'
    if (material.shortageQuantity <= 0) return t('own BOM')
    const already = planned?.get(material.itemId) ?? 0
    const quantity = subAssemblyToMake(material.shortageQuantity, already)
    if (quantity <= 0) return <span className="inspector-hint">{t('open work orders make {quantity}', { quantity: formatQty(already) })}</span>
    return (
      <>
        <button type="button" data-act="tiny" aria-label={t('Make {quantity}: {itemCode} with a work order', { itemCode: material.itemCode, quantity: formatQty(quantity) })}
          onClick={() => onMake?.(material, quantity)}>
          {t('Make {quantity}', { quantity: formatQty(quantity) })}
        </button>
        {already > 0 && <span className="inspector-hint"> {t('({quantity} already planned)', { quantity: formatQty(already) })}</span>}
      </>
    )
  }

  if (query.isLoading) return <p className="inspector-hint">{t('Checking...')}</p>
  if (query.isError) {
    return <p className="ui-danger ui-caption">{errorMessage(query.error, t('Readiness could not be checked.'))}</p>
  }
  if (!readiness) return null

  return (
    <div aria-label={t('Readiness')} className="ui-grid ui-caption">
      <div className="ui-inline">
        <strong style={{ color: readiness.ready ? 'var(--success)' : 'var(--danger)' }}>{readinessHeadline(readiness)}</strong>
        <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching} data-act="tiny">
          {query.isFetching ? t('Checking...') : t('Check again')}
        </button>
      </div>
      <ul className="ui-line-list ui-line-list--close">
        {orderedChecks(readiness).map((check) => (
          <li key={check.code} className="ui-tools">
            <span aria-label={t(MARK[check.status].label)} style={{ color: MARK[check.status].color, width: 12 }}>
              {MARK[check.status].symbol}
            </span>
            {checkText(check.message)}
          </li>
        ))}
      </ul>
      {readiness.materials.length > 0 && (
        <table role="table" className="wo-detail" data-width="full">
          <thead role="rowgroup">
            <tr role="row" className="ui-row ui-left">
              <th role="columnheader" className="wo-cell">{t('Material')}</th>
              <th role="columnheader" className="ui-cell--snug ui-right">{t('Needed')}</th>
              <th role="columnheader" className="ui-cell--snug ui-right">{t('Available')}</th>
              <th role="columnheader" className="ui-cell--snug ui-right">{t('Short')}</th>
              <th role="columnheader" className="wo-cell">{t('LOTs')}</th>
              {making && <th role="columnheader" className="wo-cell">{t('Sub-assembly')}</th>}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {readiness.materials.map((material) => (
              <tr role="row" key={material.itemId} className="ui-row">
                <td role="cell" className="wo-detail__name wo-cell">
                  {material.itemCode}
                  {material.itemName ? ` · ${material.itemName}` : ''}
                </td>
                <td role="cell" className="ui-cell--snug ui-right" data-label={t('Needed')}>{formatQty(material.requiredQuantity)} {material.unit}</td>
                <td role="cell" className="ui-cell--snug ui-right" data-label={t('Available')}>{formatQty(material.availableQuantity)}</td>
                <td role="cell" data-label={t('Short')} className="wo-cell num" style={{ color: material.shortageQuantity > 0 ? 'var(--danger)' : undefined }}>
                  {material.shortageQuantity > 0 ? formatQty(material.shortageQuantity) : '-'}
                </td>
                <td role="cell" className="wo-cell" data-label={t('LOTs')}>{material.lotTracked ? t('{count} usable', { count: material.usableLots }) : '-'}</td>
                {making && <td role="cell" className="wo-cell" data-label={t('Sub-assembly')}>{makeCell(material)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
