import type { ItemDto } from '../../../shared/types/api'

export interface ItemFilter {
  text: string
  /** '' for any status. */
  status: string
  lotTrackedOnly: boolean
  /** Only items nobody has given a unit (docs/domain/item-import.md I15). */
  noUnitOnly: boolean
}

export const EMPTY_ITEM_FILTER: ItemFilter = { text: '', status: '', lotTrackedOnly: false, noUnitOnly: false }

/**
 * Items whose code, name, type, group, barcode or SKU contains the text (ignoring case), with the status and LOT tracking
 * asked for.
 */
export function filterItems(items: ItemDto[], filter: ItemFilter): ItemDto[] {
  const text = filter.text.trim().toLowerCase()
  return items.filter(
    (item) =>
      (!text
        || [item.itemCode, item.itemName, item.itemType, item.details?.itemGroup, item.details?.barcode, item.details?.sku].some((value) =>
          (value ?? '').toLowerCase().includes(text),
        ))
      && (!filter.status || item.itemStatus === filter.status)
      && (!filter.lotTrackedOnly || item.lotManageYn === 'Y')
      && (!filter.noUnitOnly || !item.unitId),
  )
}

/**
 * Codes that more than one item uses, with how many, in code order. New items cannot take a code in use, but items
 * made before that rule can share one, and imports cannot tell such items apart.
 */
export function duplicateCodes(items: ItemDto[]): { code: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(item.itemCode, (counts.get(item.itemCode) ?? 0) + 1)
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([code, count]) => ({ code, count }))
    .sort((a, b) => a.code.localeCompare(b.code))
}
