import type { TodayWorkDto, TodayWorkGroupDto, TodayWorkRowDto } from '../../../entities/billing/api/useTodayWork'

const KINDS = ['toShip', 'toInvoice', 'toCollect', 'toPay', 'lateDeliveries'] as const
export type WorkKind = typeof KINDS[number]

/** The groups with something to do, in the order of the day: send, bill, collect, pay, chase. */
export function groupsToDo(work: TodayWorkDto | undefined): { kind: WorkKind; group: TodayWorkGroupDto }[] {
  return KINDS.flatMap((kind) => {
    const group = work?.[kind]
    return group && group.count > 0 ? [{ kind, group }] : []
  })
}

/** Where a document is acted on, with it found there. */
export function workLink(projectId: string, kind: WorkKind, row: Pick<TodayWorkRowDto, 'id' | 'number'>): string {
  const at = `/projects/${encodeURIComponent(projectId)}`
  const found = `?q=${encodeURIComponent(row.number)}`
  switch (kind) {
    case 'toShip': return `${at}/sales${found}`
    case 'toInvoice': return `${at}/sales/shipments/${encodeURIComponent(row.id)}`
    case 'toCollect': return `${at}/billing${found}`
    case 'toPay': return `${at}/billing/payables${found}`
    case 'lateDeliveries': return `${at}/inventory?tab=purchasing&order=${encodeURIComponent(row.id)}`
  }
}

/** The screen of the whole group. */
export function workScreen(projectId: string, kind: WorkKind): string {
  const at = `/projects/${encodeURIComponent(projectId)}`
  return { toShip: `${at}/sales`, toInvoice: `${at}/billing`, toCollect: `${at}/billing/receivables`, toPay: `${at}/billing/payables`,
    lateDeliveries: `${at}/inventory?tab=purchasing` }[kind]
}
