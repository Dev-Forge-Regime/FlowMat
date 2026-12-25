import type {
  PurchaseItemPricesDto, PurchaseOrderInput, SupplierDelivery, SupplierPurchaseSummaryDto,
} from '../../../entities/purchasing/api/usePurchaseOrders'
import type { SupplierDto, SupplierInput, SupplierItemDto } from '../../../entities/purchasing/api/useSuppliers'
import { formatQty } from '../../../shared/lib/formatQty'
import { t } from '../../../shared/i18n/t'

/**
 * The supplier form as typed (docs/domain/purchasing.md PO18-PO19). The contact details are the partner's and are changed under
 * Partners (docs/architecture/adr/ADR-052-supplier-is-partner.md decision 3).
 */
export interface SupplierForm {
  supplierName: string
  leadTimeDays: string
  note: string
  active: boolean
}

export const EMPTY_SUPPLIER_FORM: SupplierForm = { supplierName: '', leadTimeDays: '', note: '', active: true }

export function supplierForm(supplier: SupplierDto): SupplierForm {
  return {
    supplierName: supplier.supplierName,
    leadTimeDays: supplier.leadTimeDays == null ? '' : String(supplier.leadTimeDays),
    note: supplier.note ?? '',
    active: supplier.active,
  }
}

/** The body to save, or what is wrong with the form; the server checks again (PO18). */
export function supplierPayload(form: SupplierForm): { input: SupplierInput | null; error: string | null } {
  const name = form.supplierName.trim()
  if (!name) return { input: null, error: t('Name the supplier.') }
  const typed = form.leadTimeDays.trim()
  const days = typed === '' ? null : Number(typed)
  if (days !== null && (!Number.isInteger(days) || days < 0 || days > 365)) {
    return { input: null, error: t('Lead time is a whole number of days from 0 to 365.') }
  }
  return { input: { supplierName: name, leadTimeDays: days, note: form.note.trim() || null }, error: null }
}

/** The listed supplier with this name, ignoring case and surrounding spaces. */
export function findSupplier(suppliers: SupplierDto[], name: string): SupplierDto | undefined {
  const wanted = name.trim().toLowerCase()
  return wanted ? suppliers.find((one) => one.supplierName.toLowerCase() === wanted) : undefined
}

/** Names to offer on an order: the active listed suppliers once there is a list, else those already used (PO11, PO20). */
export function supplierChoices(suppliers: SupplierDto[], used: string[]): string[] {
  return suppliers.length > 0 ? suppliers.filter((one) => one.active).map((one) => one.supplierName) : [...used].sort((left, right) => left.localeCompare(right))
}

const byName = (left: { supplierName: string }, right: { supplierName: string }) => left.supplierName.localeCompare(right.supplierName)

/**
 * The server's sums in the order a reader of this language expects: delivery by supplier, spend and credit due by the most first
 * and then by supplier, items by code. The server orders names by their characters' codes.
 */
export function summaryInOrder(summary: SupplierPurchaseSummaryDto): SupplierPurchaseSummaryDto {
  return {
    ...summary,
    delivery: [...summary.delivery].sort(byName),
    spend: [...summary.spend].sort((left, right) => right.ordered - left.ordered || byName(left, right)),
    credits: [...summary.credits].sort((left, right) => right.due - left.due || byName(left, right)),
    pricedItems: [...summary.pricedItems].sort((left, right) => left.itemCode.localeCompare(right.itemCode)),
  }
}

/** The cheapest last price first, then by supplier in this language's order. */
export function pricesInOrder(prices: PurchaseItemPricesDto['suppliers']): PurchaseItemPricesDto['suppliers'] {
  return [...prices].sort((left, right) => left.lastPrice - right.lastPrice || byName(left, right))
}

/** Why an order's supplier would be refused, before saving: missing from the list or inactive; null when fine or unlisted (PO20). */
export function supplierProblem(suppliers: SupplierDto[], name: string): string | null {
  if (suppliers.length === 0 || !name.trim()) return null
  const found = findSupplier(suppliers, name)
  if (!found) return t('{name} is not in the supplier list.', { name: name.trim() })
  return found.active ? null : t('{name} is inactive.', { name: found.supplierName })
}

/** The day a supplier's lead time puts arrival at, ordering on {@code today} (PO21); null without a lead time. */
export function leadTimeDate(today: string, supplier: Pick<SupplierDto, 'leadTimeDays'> | undefined): string | null {
  if (!supplier || supplier.leadTimeDays == null) return null
  const date = new Date(`${today}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + supplier.leadTimeDays)
  return date.toISOString().slice(0, 10)
}

/** "2.5": the average days late of orders in after the last date, to one decimal; "—" when none was late (PO44). */
export function averageDaysLateText(row: SupplierDelivery): string {
  return row.lateArrivals ? String(Math.round((row.daysLate / row.lateArrivals) * 10) / 10) : '—'
}

/** The supplier's own codes for items whose usual supplier is this one, by item id, ignoring case in the name (PO32). */
export function supplierCodesFor(supplierName: string, usual: SupplierItemDto[]): Map<string, string> {
  const wanted = supplierName.trim().toLowerCase()
  return new Map(usual.flatMap((one) => (one.supplierName.toLowerCase() === wanted && one.supplierItemCode
    ? [[one.itemId, one.supplierItemCode] as [string, string]] : [])))
}

/** A draft purchase order for one supplier (PO30). */
export interface DraftGroup {
  supplierName: string
  expectedDate: string | null
  lines: PurchaseOrderInput['lines']
}

/**
 * Draft lines split by their items' usual suppliers (PO30): one draft per active usual supplier, by name, expected after its
 * lead time from today, a line at the supplier's own price when it has one (PO38); lines whose item has none, or an inactive
 * one, are left for a supplier to be asked for.
 */
export function draftsBySupplier(
  lines: PurchaseOrderInput['lines'],
  usual: SupplierItemDto[],
  suppliers: SupplierDto[],
  today: string,
): { groups: DraftGroup[]; rest: PurchaseOrderInput['lines'] } {
  const usualOf = new Map(usual.map((one) => [one.itemId, one]))
  const byId = new Map(suppliers.map((one) => [one.supplierId, one]))
  const groups = new Map<string, DraftGroup>()
  const rest: PurchaseOrderInput['lines'] = []
  for (const line of lines) {
    const entry = usualOf.get(line.itemId)
    const supplier = byId.get(entry?.supplierId ?? '')
    if (!supplier?.active) {
      rest.push(line)
      continue
    }
    const group = groups.get(supplier.supplierId) ?? { supplierName: supplier.supplierName, expectedDate: leadTimeDate(today, supplier), lines: [] }
    group.lines.push(entry?.unitPrice != null ? { ...line, unitPrice: entry.unitPrice } : line)
    groups.set(supplier.supplierId, group)
  }
  return { groups: [...groups.values()].sort((left, right) => left.supplierName.localeCompare(right.supplierName)), rest }
}

/** "Usually from Mill Co at 2.4 agreed.", "Usually from Mill Co; no price agreed."; null without a usual supplier (PO38, PO49). */
export function usualPriceText(usual: Pick<SupplierItemDto, 'supplierName' | 'unitPrice'> | undefined): string | null {
  if (!usual) return null
  return usual.unitPrice == null ? t('Usually from {supplier}; no price agreed.', { supplier: usual.supplierName })
    : t('Usually from {supplier} at {price} agreed.', { supplier: usual.supplierName, price: formatQty(usual.unitPrice) })
}

/** "5 days", "1 day", "same day"; empty when not known. */
export function leadTimeText(days: number | null): string {
  if (days == null) return ''
  if (days === 0) return t('same day')
  return days === 1 ? t('1 day') : t('{days} days', { days })
}
