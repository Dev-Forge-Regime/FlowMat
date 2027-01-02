import type { CustomerItemCodeDto } from '../../../entities/sales/api/useCustomerItemCodes'
import { EMPTY_LINE, type SalesLineForm } from './salesOrderModel'

/** The item the customer calls by this code, however its letters are typed; null when none of theirs is. */
export function byCustomerCode(codes: CustomerItemCodeDto[], typed: string): CustomerItemCodeDto | null {
  const wanted = typed.trim().toLowerCase()
  return wanted ? codes.find((one) => one.customerItemCode.toLowerCase() === wanted) ?? null : null
}

/** The lines with the item on the first line nothing is typed on, or on a new last line. */
export function withItem(lines: SalesLineForm[], itemId: string): SalesLineForm[] {
  const at = lines.findIndex((line) => !line.itemId && !line.quantity.trim() && !line.unitPrice.trim())
  return at < 0 ? [...lines, { ...EMPTY_LINE, itemId }] : lines.map((line, i) => (i === at ? { ...line, itemId } : line))
}
