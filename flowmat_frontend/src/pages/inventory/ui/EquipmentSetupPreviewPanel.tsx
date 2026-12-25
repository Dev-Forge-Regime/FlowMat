import { useState } from 'react'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useEquipmentSetupPreview, type SetupRuleType } from '../../../entities/catalog/api/useEquipmentSetupPreview'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { t } from '../../../shared/i18n/t'
const labels: Record<SetupRuleType, string> = {
  NONE: 'No applicable rule', EXACT_ITEM_PAIR: 'Exact item pair', ATTRIBUTE_RULE: 'Setup attribute rule',
  FROM_ITEM: 'From item to any', TO_ITEM: 'Any to item', DEFAULT: 'Default rule',
}
export function EquipmentSetupPreviewPanel({ equipmentId, projectId }: { equipmentId: string; projectId: string }) {
  const items = useItemsQuery(projectId)
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  // A refreshed item list can remove a selection. Do not show its old cached preview behind an empty select.
  const fromAvailable = !items.isError && Boolean(items.data?.some((item) => item.itemId === from))
  const toAvailable = !items.isError && Boolean(items.data?.some((item) => item.itemId === to))
  const preview = useEquipmentSetupPreview(equipmentId, fromAvailable ? from : '', toAvailable ? to : '')
  const selected = fromAvailable && toAvailable
  return <section aria-label={t('Saved setup preview')} className="ui-grid ui-detail">
    <strong>{t('Saved setup preview')}</strong>
    <p className="inspector-hint ui-flush">{t('Check which saved rule applies to a pair of items. Unsaved attribute and rule edits are excluded; preview does not change a plan.')}</p>
    <div className="ui-pickers">
      {([['From item for preview', from, setFrom], ['To item for preview', to, setTo]] as const).map(([label, value, onChange]) =>
        <label key={label}>{t(label)}
          <select value={value} disabled={items.isPending || items.isError}
            onChange={(event) => onChange(event.target.value)}>
            <option value="">{t('Choose item')}</option>
            {(items.data ?? []).map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
          </select>
        </label>)}
      <button type="button" disabled={!selected || preview.isFetching} onClick={() => void preview.refetch()}>{t('Reload saved preview')}</button>
    </div>
    {selected && preview.isFetching && <p role="status" className="ui-flush">{t('Loading saved setup preview...')}</p>}
    {selected && preview.data && !preview.isError && !preview.isFetching && <p role="status" className="ui-flush">
      {t(labels[preview.data.ruleType])}: {t('{count} min', { count: preview.data.minutes })}
    </p>}
    {(items.isError || (selected && preview.isError)) && <p role="alert" className="ui-flush">{errorMessage(items.error ?? preview.error)}</p>}
  </section>
}
