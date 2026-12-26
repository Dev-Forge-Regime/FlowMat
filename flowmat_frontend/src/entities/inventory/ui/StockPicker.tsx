import { useStockPages } from '../api/useInventoriesQuery'
import { t } from '../../../shared/i18n/t'
import type { InventoryDto } from '../../../shared/types/api'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'

/**
 * Chooses one stock record without reading them all (docs/architecture/adr/ADR-103-list-paging.md): what is typed is looked for in
 * the place, the LOT and the item on the server. The chosen record stays chosen whatever is searched for next.
 */
export function StockPicker({ projectId, label, chosen, onChoose, offered, optionText, required }: {
  projectId: string
  label: string
  chosen: InventoryDto | null
  onChoose: (record: InventoryDto | null) => void
  /** Which of the records found can be chosen, in the order to show them. */
  offered?: (records: InventoryDto[]) => InventoryDto[]
  optionText: (record: InventoryDto) => string
  /** The form around it cannot be sent without a choice. */
  required?: boolean
}) {
  const search = useSearchText()
  const query = useStockPages(projectId, { itemId: '', low: false, q: search.text })
  const loaded = query.data?.pages.flatMap((page) => page.items) ?? []
  const records = offered ? offered(loaded) : loaded
  const options = chosen && !records.some((one) => one.inventoryId === chosen.inventoryId) ? [chosen, ...records] : records
  return <div className="ui-stack--tight">
    <label className="ui-field">{label}
      <select value={chosen?.inventoryId ?? ''} required={required}
        onChange={(event) => onChoose(options.find((one) => one.inventoryId === event.target.value) ?? null)}>
        <option value="">{t('Choose...')}</option>
        {options.map((one) => <option key={one.inventoryId} value={one.inventoryId}>{optionText(one)}</option>)}
      </select>
    </label>
    <SearchBox label={t('Search stock to choose')} placeholder={t('place, LOT or item')} search={search} />
    {query.isError && <p role="alert" className="ui-danger ui-flush">{t('Could not load the stock.')}</p>}
    {query.isSuccess && records.length === 0 && !query.hasNextPage && <span className="inspector-hint">{t('No stock to choose from matches.')}</span>}
    <MoreRows query={query} shown={loaded.length} oldestFirst />
  </div>
}
