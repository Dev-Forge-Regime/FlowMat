import { useIsProjectOwner } from '../../../entities/project/api/useIsProjectOwner'
import {
  useInventorySettingsQuery,
  useSaveInventorySettingsMutation,
  type StorageConditionPolicy as Policy,
} from '../../../entities/inventory/api/useInventorySettings'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { t } from '../../../shared/i18n/t'

/** Whether stock is refused in a place kept otherwise than the item (docs/domain/storage-location.md SL5-SL7); the owner chooses. */
export function StorageConditionPolicy({ projectId }: { projectId: string }) {
  const query = useInventorySettingsQuery(projectId)
  const save = useSaveInventorySettingsMutation(projectId)
  const owner = useIsProjectOwner(projectId)
  const policy = query.data?.storageConditionPolicy ?? 'warn'
  return <div role="group" aria-label={t('Storage condition policy')} className="ui-setting">
    <label>{t('When a place\'s storage condition differs from an item\'s')}{' '}
      <select aria-label={t('Different storage condition')} value={policy} disabled={!owner || save.isPending}
        onChange={(event) => save.mutate({ storageConditionPolicy: event.target.value as Policy, expectedVersion: query.data?.version ?? null })}>
        <option value="warn">{t('warn only')}</option>
        <option value="refuse">{t('refuse the stock')}</option>
      </select>
    </label>
    {!owner && <span className="inspector-hint"> {t('(the project owner chooses)')}</span>}
    {save.isError && <p role="alert">{errorMessage(save.error, t('The setting was not saved.'))}</p>}
  </div>
}
