import { nameOf } from '../../../shared/i18n/t'

/** The stored codes the item form offers. The codes are what the server keeps; the screen names them through nameOf(). */
export const ITEM_TYPE_SUGGESTIONS = ['generic', 'raw_material', 'component', 'semi_finished', 'finished_good', 'consumable']

/** The code of a kind typed or picked by its name on the screen; a kind of the person's own is kept as written. */
export function itemTypeCode(typed: string): string {
  const name = typed.trim()
  return ITEM_TYPE_SUGGESTIONS.find((code) => nameOf('itemType', code) === name) ?? name
}

export const RESOURCE_CATEGORIES = ['material', 'labor', 'energy', 'equipment', 'other']

export const ITEM_STATUSES = ['active', 'inactive', 'discontinued']

/** The units every installation starts with (V15__unit_master_permission_and_seed.sql) and the kinds a unit measures. */
export const SEEDED_UNIT_NAMES = ['Each', 'Kilogram', 'Gram', 'Tonne', 'Litre', 'Millilitre', 'Metre', 'Centimetre', 'Millimetre']

export const UNIT_TYPES = ['count', 'mass', 'volume', 'length', 'area', 'time', 'energy']
