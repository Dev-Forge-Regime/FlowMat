import { useState } from 'react'
import { AllocatedStockMove } from './AllocatedStockMove'
import { useStockAllocationMutations, useStockAllocationsQuery } from '../../../entities/production/api/useStockAllocations'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { WorkOrderDto } from '../../../shared/types/api'
import { allocationPlace, canAllocateFromBom, hasOpen, planSummary } from '../model/allocationModel'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

/**
 * Stock reserved for the work order (docs/domain/stock-allocation.md): what is allocated, what its runs used, what was
 * given back. Allocating takes the BOM's materials for what is still to make, expiring LOTs first.
 */
export function WorkOrderAllocations({ order, projectId }: { order: WorkOrderDto; projectId: string }) {
  const [moveId, setMoveId] = useState<string | null>(null)
  const [moveLocked, setMoveLocked] = useState(false)
  const query = useStockAllocationsQuery(order.workOrderId)
  const { allocate, release, releaseAll } = useStockAllocationMutations(projectId, order.workOrderId)
  const allocations = query.data?.allocations ?? []
  const plan = allocate.data?.plan ?? []
  const failure = allocate.isError ? allocate.error : release.isError ? release.error : releaseAll.isError ? releaseAll.error : null
  const stockBusy = allocate.isPending || release.isPending || releaseAll.isPending
  const busy = stockBusy || moveLocked
  const moving = allocations.find((allocation) => allocation.allocationId === moveId)
  if (allocations.length === 0 && !canAllocateFromBom(order)) return null

  return (
    <section aria-label={t('Allocated stock')} className="ui-stack--snug ui-order-part">
      <div className="ui-inline">
        <strong>{t('Allocated stock')}</strong>
        {canAllocateFromBom(order) && (
          <button type="button" disabled={busy} data-act="tiny" onClick={() => allocate.mutate()}>{t('Allocate materials')}</button>
        )}
        {hasOpen(allocations) && (
          <button type="button" disabled={busy} data-act="tiny" onClick={async () => {
            if (await askConfirm({ message: t('Give back everything still allocated to this order?'), action: t('Release all') })) releaseAll.mutate()
          }}>{t('Release all')}</button>
        )}
      </div>
      {allocate.isSuccess && <span role="status">{planSummary(plan)}</span>}
      {failure && <p role="alert" className="ui-danger ui-flush">{errorMessage(failure)}</p>}
      {allocations.length === 0
        ? <span className="inspector-hint">{t('Nothing allocated yet; its stock can still go to other orders.')}</span>
        : (
          <table role="table" className="wo-detail" aria-label={t('Allocations')} data-width="full">
            <thead role="rowgroup">
              <tr role="row" className="ui-row ui-left">
                <th role="columnheader" className="wo-cell">{t('Material')}</th><th role="columnheader" className="wo-cell num">{t('Allocated')}</th><th role="columnheader" className="wo-cell num">{t('Used')}</th><th role="columnheader" className="wo-cell num">{t('Released')}</th>
                <th role="columnheader" className="wo-cell num">{t('Left')}</th><th role="columnheader" className="wo-cell">{t('Status')}</th><th role="columnheader" className="wo-cell"><span className="sr-only">{t('Row actions')}</span></th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {allocations.map((allocation) => (
                <tr role="row" key={allocation.allocationId} style={{ borderBottom: '1px solid var(--border)' }}>
                  <td role="cell" className="wo-detail__name wo-cell">{allocation.itemCode ?? allocation.itemId} · {allocationPlace(allocation)}</td>
                  <td role="cell" className="wo-cell num" data-label={t('Allocated')}>{formatQty(allocation.quantity)}</td>
                  <td role="cell" className="wo-cell num" data-label={t('Used')}>{formatQty(allocation.consumedQuantity)}</td>
                  <td role="cell" className="wo-cell num" data-label={t('Released')}>{formatQty(allocation.releasedQuantity)}</td>
                  <td role="cell" className="wo-cell num" data-label={t('Left')}>{formatQty(allocation.remaining)}</td>
                  <td role="cell" className="wo-cell" data-label={t('Status')}>{nameOf('allocationStatus', allocation.status)}</td>
                  <td role="cell" className="wo-cell">
                    {allocation.status === 'open' && (
                      <button type="button" disabled={busy} data-act="tiny" onClick={() => release.mutate(allocation.allocationId)}>
                        {t('Release')}
                      </button>
                    )}
                    {allocation.status === 'open' && <button type="button" disabled={busy} onClick={() => setMoveId(allocation.allocationId)}>{t('Move allocated')}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      {moving && <AllocatedStockMove key={`${order.workOrderId}:${moving.allocationId}`} projectId={projectId} workOrderId={order.workOrderId} allocation={moving} blocked={stockBusy} onLocked={setMoveLocked} />}
    </section>
  )
}
