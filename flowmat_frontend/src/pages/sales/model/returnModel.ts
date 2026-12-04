import type { SalesShipmentDto } from '../../../entities/sales/api/useSalesShipments'
import type { SalesReturnDto, SalesReturnInput } from '../../../entities/sales/api/useSalesReturns'
import { formatQty } from '../../../shared/lib/formatQty'
import { t } from '../../../shared/i18n/t'

/** A shipped line and how much of it can still come back: what left on it less returns that are not cancelled. */
export interface ReturnableLine {
  shipmentLineId: string
  label: string
  left: number
}

export function returnableLines(shipments: SalesShipmentDto[], returns: SalesReturnDto[]): ReturnableLine[] {
  const back = new Map<string, number>()
  returns.filter((one) => one.status === 'returned')
    .forEach((one) => back.set(one.shipmentLineId, (back.get(one.shipmentLineId) ?? 0) + one.quantity))
  return shipments.filter((one) => one.status === 'shipped').flatMap((shipment) => shipment.lines.map((line) => {
    const left = Math.round((line.quantity - (back.get(line.lineId) ?? 0)) * 10000) / 10000
    return { shipmentLineId: line.lineId, left,
      label: `${shipment.shipmentNumber} · ${line.itemCode}${line.lotNo ? ` · LOT ${line.lotNo}` : ''} · ${t('{quantity} can come back',
        { quantity: formatQty(left) })}` }
  })).filter((line) => line.left > 0)
}

export interface ReturnForm {
  shipmentLineId: string
  quantity: string
  location: string
  replace: boolean
  returnedOn: string
  reason: string
}

const DECIMAL = /^\d{1,10}(\.\d{1,4})?$/

/** The return to send, or why not; the server checks the same against the shipment as it is then. */
export function returnPayload(form: ReturnForm, lines: ReturnableLine[], requestId: string):
  { input: SalesReturnInput | null; error: string | null } {
  const line = lines.find((one) => one.shipmentLineId === form.shipmentLineId)
  if (!line) return { input: null, error: t('Choose what came back.') }
  const quantity = form.quantity.trim()
  if (!DECIMAL.test(quantity) || Number(quantity) <= 0) {
    return { input: null, error: t('The quantity is more than 0, with at most four decimals.') }
  }
  if (Number(quantity) > line.left + 1e-9) return { input: null, error: t('Only {left} can come back.', { left: formatQty(line.left) }) }
  if (!form.returnedOn) return { input: null, error: t('Give the date.') }
  if (!form.reason.trim()) return { input: null, error: t('Say why it came back.') }
  return { error: null, input: { shipmentLineId: line.shipmentLineId, quantity: Number(quantity), location: form.location.trim() || null,
    replace: form.replace, returnedOn: form.returnedOn, reason: form.reason.trim(), requestId } }
}
