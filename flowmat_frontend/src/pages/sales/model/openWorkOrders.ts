import type { OpenWorkOrderDto, SalesOrderDto } from '../../../entities/sales/api/useSalesOrders'
import { t } from '../../../shared/i18n/t'

const OPEN = ['draft', 'approved', 'in_progress']

/** Whether any work order made for the order's lines is still open, so there is something to ask about (ADR-055 decision 7). */
export function hasOpenWorkOrders(order: SalesOrderDto): boolean {
  return order.lines.some((line) => (line.workOrders ?? []).some((one) => OPEN.includes(one.status)))
}

/** The chosen work orders that can still be chosen: a list read again may have moved one on. */
export function stillChosen(workOrders: OpenWorkOrderDto[], chosen: string[]): OpenWorkOrderDto[] {
  return workOrders.filter((one) => one.blockedBy === null && chosen.includes(one.workOrderId))
}

/** Why a work order cannot be chosen. */
export function blockedText(blockedBy: NonNullable<OpenWorkOrderDto['blockedBy']>): string {
  return blockedBy === 'started' ? t('It has started, so it is finished, not cancelled.') : t('Only the project owner cancels work orders.')
}
