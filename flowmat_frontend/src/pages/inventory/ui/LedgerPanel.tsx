import { dateLocale } from '../../../shared/lib/dateLocale'
import { useEffect, useMemo, useState } from 'react'
import { useInventoriesQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { fetchLedgerPage, useLedgerSearchQuery } from '../../../entities/inventory/api/useLedgerSearch'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { InventoryTransactionDto, ItemDto } from '../../../shared/types/api'
import { EMPTY_LEDGER_FILTER, LEDGER_TYPES, ledgerCsv, toSearchParams, type LedgerFilter } from '../model/ledgerModel'
import { t, nameOf } from '../../../shared/i18n/t'
import { FilterChips } from '../../../shared/ui/FilterChips'
import { LoadingState, EmptyState } from '../../../shared/ui/States'

const CSV_PAGE = 500
const CSV_MAX_ROWS = 25_000

/**
 * Every stock movement of the project, filtered and paged on the server (docs/domain/stock-ledger.md): narrowed by type,
 * item, dates and text, and downloadable as CSV exactly as filtered.
 */
export function LedgerPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const inventoriesQuery = useInventoriesQuery(projectId)
  const [filter, setFilter] = useState<LedgerFilter>(EMPTY_LEDGER_FILTER)
  const [textInput, setTextInput] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportNote, setExportNote] = useState<string | null>(null)

  // Search once typing pauses instead of on every key.
  useEffect(() => {
    const timer = setTimeout(() => setFilter((current) => (current.text === textInput ? current : { ...current, text: textInput })), 300)
    return () => clearTimeout(timer)
  }, [textInput])

  const params = useMemo(() => toSearchParams(filter), [filter])
  const ledgerQuery = useLedgerSearchQuery(projectId, params)
  const rows = ledgerQuery.data?.pages.flatMap((page) => page.items) ?? []

  const itemLabel = useMemo(() => {
    const labels = new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`]))
    return (itemId: string) => labels.get(itemId) ?? itemId
  }, [items])
  const place = useMemo(() => {
    const places = new Map(
      (inventoriesQuery.data ?? []).map((row) => [row.inventoryId, `${row.location ?? '-'}${row.lotNo ? ` · LOT ${row.lotNo}` : ''}`]),
    )
    return (inventoryId: string) => places.get(inventoryId) ?? ''
  }, [inventoriesQuery.data])

  function update(patch: Partial<LedgerFilter>) {
    setFilter((current) => ({ ...current, ...patch }))
  }

  async function download() {
    setExporting(true)
    setExportNote(null)
    try {
      const all: InventoryTransactionDto[] = []
      let cursor: string | null = null
      do {
        const page = await fetchLedgerPage(projectId, params, cursor, CSV_PAGE)
        all.push(...page.items)
        cursor = page.nextCursor
      } while (cursor && all.length < CSV_MAX_ROWS)
      if (cursor) setExportNote(`Only the newest ${all.length} movements were exported; narrow the filter for the rest.`)
      const blob = new Blob([ledgerCsv(all, itemLabel, place)], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `stock-movements-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      setExportNote(errorMessage(error, 'The export failed.'))
    } finally {
      setExporting(false)
    }
  }

  return (
    <section aria-label={t('Stock movements')} className="ui-stack--12">
      <div className="ui-toolbar-end ui-caption">
        <label className="ui-field">
          <span>{t('Type')}</span>
          <select value={filter.type} onChange={(e) => update({ type: e.target.value })}>
            <option value="">{t('All types')}</option>
            {LEDGER_TYPES.map((type) => <option key={type} value={type}>{nameOf('ledgerType', type)}</option>)}
          </select>
        </label>
        <label className="ui-field">
          <span>{t('Item')}</span>
          <select value={filter.itemId} onChange={(e) => update({ itemId: e.target.value })}>
            <option value="">{t('All items')}</option>
            {items.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
          </select>
        </label>
        <label className="ui-field">
          <span>{t('From date')}</span>
          <input type="date" value={filter.from} onChange={(e) => update({ from: e.target.value })} />
        </label>
        <label className="ui-field">
          <span>{t('To date')}</span>
          <input type="date" value={filter.to} onChange={(e) => update({ to: e.target.value })} />
        </label>
        <label className="ui-field ui-field--fill">
          <span>{t('Search')}</span>
          <input value={textInput} onChange={(e) => setTextInput(e.target.value)} placeholder={t('note, reference or who')} />
        </label>
        <button
          type="button"
          onClick={() => {
            setTextInput('')
            setFilter(EMPTY_LEDGER_FILTER)
          }}
        >
          {t('Clear')}
        </button>
        <button type="button" disabled={rows.length === 0 || exporting} onClick={() => void download()}>
          {exporting ? t('Preparing CSV...') : t('Download CSV')}
        </button>
        <FilterChips chips={[
          ...(filter.type ? [{ key: 'type', label: t('Type: {value}', { value: nameOf('ledgerType', filter.type) }), remove: () => update({ type: '' }) }] : []),
          ...(filter.itemId ? [{ key: 'item', label: t('Item: {value}', { value: items.find((item) => item.itemId === filter.itemId)?.itemCode ?? filter.itemId }),
            remove: () => update({ itemId: '' }) }] : []),
          ...(filter.from ? [{ key: 'from', label: t('From {date}', { date: filter.from }), remove: () => update({ from: '' }) }] : []),
          ...(filter.to ? [{ key: 'to', label: t('To {date}', { date: filter.to }), remove: () => update({ to: '' }) }] : []),
          ...(textInput.trim() ? [{ key: 'text', label: t('Search: {text}', { text: textInput.trim() }), remove: () => {
            setTextInput('')
            update({ text: '' })
          } }] : []),
        ]} />
      </div>
      {exportNote && <p role="status" className="ui-flush ui-caption">{exportNote}</p>}

      {ledgerQuery.isLoading && <LoadingState message={t('Loading movements...')} />}
      {ledgerQuery.isError && <p className="ui-danger">{errorMessage(ledgerQuery.error, 'Failed to load movements.')}</p>}
      {ledgerQuery.isSuccess && rows.length === 0 && (textInput || Object.values(filter).some(Boolean)
        ? <EmptyState message={t('No movements match.')}>
          <button type="button" onClick={() => {
            setTextInput('')
            setFilter(EMPTY_LEDGER_FILTER)
          }}>{t('Clear the filter')}</button>
        </EmptyState>
        : <EmptyState message={t('No stock has moved yet.')} />)}
      {rows.length > 0 && (
        <table data-width="full" data-size="caption">
          <thead>
            <tr className="ui-thead-row">
              <th className="ui-cell">{t('Time')}</th>
              <th className="ui-cell">{t('Type')}</th>
              <th className="ui-cell">{t('Item')}</th>
              <th className="ui-cell">{t('Place')}</th>
              <th className="ui-cell ui-right">{t('Change')}</th>
              <th className="ui-cell ui-right">{t('After')}</th>
              <th className="ui-cell">{t('Reference')}</th>
              <th className="ui-cell">{t('Note')}</th>
              <th className="ui-cell">{nameOf('ledgerColumn', 'By')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.inventoryTransactionId} className="ui-row">
                <td className="ui-cell">{row.createdAt ? new Date(row.createdAt).toLocaleString(dateLocale()) : '-'}</td>
                <td className="ui-cell">{nameOf('ledgerType', row.transactionType)}</td>
                <td className="ui-cell">{itemLabel(row.itemId)}</td>
                <td className="ui-cell">{place(row.inventoryId) || '-'}</td>
                <td className="ui-cell ui-right" style={{ color: row.quantityDelta < 0 ? 'var(--danger)' : row.quantityDelta > 0 ? 'var(--success)' : undefined }}>
                  {row.quantityDelta > 0 ? '+' : ''}
                  {formatQty(row.quantityDelta)}
                  {row.reservedDelta !== 0 ? ` ${t('(res. {reservedDelta}{reservedDelta2})', { reservedDelta: row.reservedDelta > 0 ? '+' : '', reservedDelta2: formatQty(row.reservedDelta) })}` : ''}
                </td>
                <td className="ui-cell ui-right">{formatQty(row.quantityAfter)}</td>
                <td className="ui-cell">{row.referenceType ?? '-'}</td>
                <td className="ui-cell">{row.note ?? ''}</td>
                <td className="ui-cell">{row.createdBy ?? '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {ledgerQuery.hasNextPage && (
        <button type="button" disabled={ledgerQuery.isFetchingNextPage} onClick={() => void ledgerQuery.fetchNextPage()}>
          {ledgerQuery.isFetchingNextPage ? t('Loading...') : t('Show more')}
        </button>
      )}
    </section>
  )
}
