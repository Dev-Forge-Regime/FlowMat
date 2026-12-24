import { useState } from 'react'
import { useProjectTimeZone } from '../../../entities/project/api/useProjectTimeZone'
import { usePurchaseOrderMutations, type PurchaseOrderInput } from '../../../entities/purchasing/api/usePurchaseOrders'
import { useSupplierItemsQuery, useSuppliersQuery } from '../../../entities/purchasing/api/useSuppliers'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { projectToday } from '../model/equipmentScheduleModel'
import { draftsBySupplier, type DraftGroup } from '../model/supplierModel'
import { t } from '../../../shared/i18n/t'
import { askConfirm, askText } from '../../../shared/ui/ask'

const lineCount = (count: number) => `${count} ${count === 1 ? 'line' : 'lines'}`

/**
 * Drafts purchase orders for lines by their items' usual suppliers (docs/domain/purchasing.md PO30): one draft per active usual
 * supplier, expected after its lead time, and the lines without one on a draft for a supplier asked for. Without a usual
 * supplier among the lines it only asks for one supplier, as before.
 */
export function useUsualSupplierDrafts(projectId: string) {
  const suppliers = useSuppliersQuery(projectId).data ?? []
  const usual = useSupplierItemsQuery(projectId).data ?? []
  const timeZone = useProjectTimeZone(projectId).query.data?.timeZone
  const { create } = usePurchaseOrderMutations(projectId)
  const [busy, setBusy] = useState(false)

  /** What happened, for the status line; null when it was called off. A place given is where the drafts are to arrive (PO40). */
  async function draft(lines: PurchaseOrderInput['lines'], note: string, deliverTo: string | null = null): Promise<{ error: boolean; text: string } | null> {
    const plan = draftsBySupplier(lines, usual, suppliers, projectToday(timeZone, new Date()))
    const groups: DraftGroup[] = [...plan.groups]
    if (groups.length > 0) {
      const list = groups.map((one) => `${one.supplierName} (${lineCount(one.lines.length)})`).join(', ')
      const rest = plan.rest.length > 0 ? ` ${t('and {lines} without a usual supplier', { lines: lineCount(plan.rest.length) })}` : ''
      if (!await askConfirm({ message: t('Draft purchase orders for {list}?', { list: `${list}${rest}` }), action: t('Draft purchase orders') })) return null
    }
    if (plan.rest.length > 0) {
      const supplier = await askText({ message: groups.length > 0
        ? t('Which supplier is the draft for the {lines} without a usual supplier?', { lines: lineCount(plan.rest.length) })
        : t('Which supplier is the draft purchase order for?'), action: t('Draft purchase order') })
      if (supplier?.trim()) groups.push({ supplierName: supplier.trim(), expectedDate: null, lines: plan.rest })
      else if (groups.length === 0) return null
    }
    setBusy(true)
    const done: { orderNumber: string; supplierName: string; lines: number }[] = []
    try {
      for (const group of groups) {
        const order = await create.mutateAsync({ projectId, supplierName: group.supplierName, expectedDate: group.expectedDate, note, lines: group.lines,
          ...(deliverTo ? { deliverTo } : {}) })
        done.push({ orderNumber: order.orderNumber, supplierName: order.supplierName, lines: order.lines.length })
      }
      return done.length === 1
        ? { error: false, text: t('Drafted {order} with {lines}; check and order it on the Purchasing tab.', { order: done[0].orderNumber, lines: lineCount(done[0].lines) }) }
        : { error: false, text: t('Drafted {orders}; check and order them on the Purchasing tab.', { orders: done.map((one) => t('{order} for {supplier} with {lines}', { order: one.orderNumber, supplier: one.supplierName, lines: lineCount(one.lines) })).join(', ') }) }
    } catch (error) {
      const before = done.length > 0 ? `${t('Drafted {orders}; then:', { orders: done.map((one) => one.orderNumber).join(', ') })} ` : ''
      return { error: true, text: before + errorMessage(error, t('The draft purchase order was refused.')) }
    } finally {
      setBusy(false)
    }
  }

  return { draft, busy }
}
