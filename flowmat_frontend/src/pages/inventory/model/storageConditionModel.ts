import { t } from '../../../shared/i18n/t'
import type { StockByPlaceDto } from '../../../entities/inventory/api/useInventoriesQuery'
import type { StorageLocationDto } from '../../../entities/inventory/api/useStorageLocations'
import type { ItemDto } from '../../../shared/types/api'

/**
 * Storage conditions of places and items (docs/domain/storage-location.md SL1-SL4). Both are free text; two are the same when
 * they match trimmed, with inner spaces collapsed and ignoring case. Differences are pointed out, never enforced.
 */
export function conditionKey(condition: string | null | undefined): string | null {
  const key = (condition ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
  return key === '' ? null : key
}

/** A place's condition: its own, else that of the nearest place it sits in that has one (SL1). */
export function effectiveCondition(
  locations: StorageLocationDto[],
  location: StorageLocationDto,
): { condition: string | null; from: StorageLocationDto | null } {
  const byId = new Map(locations.map((one) => [one.locationId, one]))
  const seen = new Set<string>()
  let place: StorageLocationDto | undefined = location
  while (place && !seen.has(place.locationId)) {
    seen.add(place.locationId)
    if (conditionKey(place.storageCondition)) {
      return { condition: (place.storageCondition ?? '').trim(), from: place === location ? null : place }
    }
    place = place.parentLocationId ? byId.get(place.parentLocationId) : undefined
  }
  return { condition: null, from: null }
}

/** "Chilled", "Chilled (from WH-A)" or "—". */
export function conditionText(locations: StorageLocationDto[], location: StorageLocationDto): string {
  const { condition, from } = effectiveCondition(locations, location)
  if (!condition) return '—'
  return from ? t('{condition} (from {code})', { condition, code: from.locationCode }) : condition
}

/**
 * Why an item should not go to a place, e.g. `FISH is kept "Frozen"; B1 is "Chilled".`; null when the place is not listed,
 * either has no condition, or they match (SL3).
 */
export function conditionWarning(
  locations: StorageLocationDto[],
  code: string,
  itemCode?: string,
  itemCondition?: string | null,
): string | null {
  const wanted = conditionKey(itemCondition)
  const key = code.trim().toLowerCase()
  if (!wanted || !key) return null
  const place = locations.find((one) => one.locationCode.trim().toLowerCase() === key)
  if (!place) return null
  const { condition } = effectiveCondition(locations, place)
  if (!conditionKey(condition) || conditionKey(condition) === wanted) return null
  return t('{item} is kept "{wanted}"; {place} is "{condition}".', { item: itemCode ?? t('This item'), wanted: (itemCondition ?? '').trim(), place: place.locationCode, condition: condition ?? '' })
}

/** "1 record needs another condition: FISH (Frozen)". */
export function mismatchText({ mismatched, wanting }: Pick<StockByPlaceDto['places'][number], 'mismatched' | 'wanting'>): string {
  const values = { count: mismatched, items: wanting.map((one) => `${one.itemCode} (${one.storageCondition})`).join(', ') }
  return t(mismatched === 1 ? '{count} record needs another condition: {items}' : '{count} records need another condition: {items}', values)
}

/** Conditions places and items use, each once as first written, sorted: suggestions for a place's condition. */
export function knownConditions(
  locations: StorageLocationDto[],
  items: Pick<ItemDto, 'details'>[],
): string[] {
  const seen = new Map<string, string>()
  for (const value of [...locations.map((one) => one.storageCondition), ...items.map((item) => item.details?.storageCondition)]) {
    const key = conditionKey(value)
    if (key && !seen.has(key)) seen.set(key, (value ?? '').trim().replace(/\s+/g, ' '))
  }
  return [...seen.values()].sort((left, right) => left.localeCompare(right))
}
