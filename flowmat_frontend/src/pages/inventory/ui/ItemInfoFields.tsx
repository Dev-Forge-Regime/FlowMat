import { ITEM_INFO_LABELS, type ItemInfoForm } from '../model/itemInfoModel'
import { nameOf, t } from '../../../shared/i18n/t'

const MAX: Record<keyof ItemInfoForm, number> = { itemGroup: 50, spec: 200, barcode: 100, sku: 100, storageCondition: 100, description: 2000 }

/**
 * The item's descriptive fields (docs/domain/item-details.md), folded away unless the item has some. Saving sends them
 * all, so emptying a field clears it.
 */
export function ItemInfoFields({ value, onChange }: { value: ItemInfoForm; onChange: (value: ItemInfoForm) => void }) {
  const filled = ITEM_INFO_LABELS.filter(([key]) => value[key].trim()).length
  return (
    <details open={filled > 0} className="ui-extra-fields">
      <summary className="ui-click ui-small">{t('More details')}{filled > 0 ? ` (${filled})` : ''}</summary>
      <div className="ui-grid ui-follow">
        {ITEM_INFO_LABELS.map(([key, label]) => (
          <label key={key} className="ui-field">
            <span>{nameOf('itemInfo', label)}</span>
            {key === 'description' ? (
              <textarea rows={3} maxLength={MAX[key]} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
            ) : (
              <input maxLength={MAX[key]} value={value[key]} onChange={(e) => onChange({ ...value, [key]: e.target.value })} />
            )}
          </label>
        ))}
      </div>
    </details>
  )
}
