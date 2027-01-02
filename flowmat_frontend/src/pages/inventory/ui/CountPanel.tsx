import { useMemo, useRef, useState, type FormEvent } from 'react'
import { useInventoryTotalsQuery, useScopedStockQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { useStockAnalysisQuery } from '../../../entities/inventory/api/useStockAnalysis'
import { useInventoryCountMutation, type InventoryCountResultDto, type InventoryCountInput } from '../../../entities/inventory/api/useInventoryCount'
import { useStorageLocationsQuery } from '../../../entities/inventory/api/useStorageLocations'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ItemDto } from '../../../shared/types/api'
import { ABC_COUNT_DAYS, COUNT_DUE_DAYS, COUNT_WHOLE_AT_MOST, buildCountLines, countDifference, countDue, countIntervalDays, filterCountRows, lastCountedLabel, snapshotCountEntries, type CountDraft } from '../model/countModel'
import { countSheetCsv, entriesFromSheet, sheetScopeText } from '../model/countSheetModel'
import { codesWithin } from '../model/locationModel'
import { t } from '../../../shared/i18n/t'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'

/**
 * Stock count (docs/domain/stock-count.md): type what is physically there for the records counted, then apply them all
 * at once. Blank records are left alone. If a record moved while counting, the whole count is refused and nothing
 * changes, so it can be counted again. A small stock is read whole; a large one is narrowed to an item or a place first, and
 * everything there is read, never a part of it (docs/architecture/adr/ADR-103-list-paging.md).
 */
export function CountPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const countMutation = useInventoryCountMutation(projectId)
  const [filter, setFilter] = useState('')
  const [dueOnly, setDueOnly] = useState(false)
  // A listed place: only records there or at a place inside it (docs/domain/storage-location.md).
  const [place, setPlace] = useState('')
  const [itemId, setItemId] = useState('')
  const locations = useStorageLocationsQuery(projectId).data ?? []
  const chosenPlace = locations.find((one) => one.locationId === place)
  // Decided once, so that a record more or less while counting does not change what is on the screen.
  const totalsQuery = useInventoryTotalsQuery(projectId)
  const [whole, setWhole] = useState<boolean | null>(null)
  if (whole === null && totalsQuery.data) setWhole(totalsQuery.data.records <= COUNT_WHOLE_AT_MOST)
  const narrowed = whole === false || (whole === null && totalsQuery.isError)
  const scoped = Boolean(itemId || chosenPlace)
  const inventoriesQuery = useScopedStockQuery(projectId,
    narrowed ? { itemId, location: chosenPlace?.locationCode ?? '' } : { itemId: '', location: '' }, narrowed ? scoped : whole === true)
  const [draft, setDraft] = useState<CountDraft>({ entries: {}, expectedQuantities: {} })
  const { entries, expectedQuantities } = draft
  const [note, setNote] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [result, setResult] = useState<InventoryCountResultDto | null>(null)
  const [blindSheet, setBlindSheet] = useState(false)
  const [sheetMessage, setSheetMessage] = useState<string | null>(null)
  const [loadingSheet, setLoadingSheet] = useState(false)
  const sheetReadGeneration = useRef(0)

  const itemLabel = useMemo(() => {
    const labels = new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`]))
    return (itemId: string) => labels.get(itemId) ?? itemId
  }, [items])
  const allRows = (!narrowed || scoped) && inventoriesQuery.data ? inventoriesQuery.data : []
  // ABC classes over the last 90 days of use set how often each record is counted.
  const analysisQuery = useStockAnalysisQuery(projectId, 90)
  const abcByItem = useMemo(
    () => new Map((analysisQuery.data?.lines ?? []).map((line) => [line.itemId, line.abcClass])),
    [analysisQuery.data],
  )
  const intervalOf = (itemId: string) => countIntervalDays(abcByItem.get(itemId))
  const isDue = (row: (typeof allRows)[number]) => countDue(row, new Date(), intervalOf(row.itemId))
  const due = allRows.filter(isDue).length
  const within = place && !narrowed ? codesWithin(locations, place) : null
  const rows = filterCountRows(allRows, filter, itemLabel)
    .filter((row) => !dueOnly || isDue(row))
    .filter((row) => !within || within.has(row.location?.trim().toLowerCase() ?? ''))
  const failureStatus = errorStatus(countMutation.error)
  const unconfirmed = countMutation.isError && (failureStatus === null || failureStatus >= 500)
  const inputsLocked = countMutation.isPending || unconfirmed || loadingSheet
  const typed = Object.values(entries).filter((value) => value.trim() !== '').length

  // What the rows are narrowed to, said on the screen and in the sheet.
  const scope = [itemId && itemLabel(itemId), chosenPlace?.path, filter.trim() && `"${filter.trim()}"`, dueOnly && t('due for a count')]
    .filter(Boolean).join(' · ')
  // Typed counts belong to the records read; they are applied or cleared before others are read.
  const scopeLocked = narrowed && (inputsLocked || typed > 0)

  function downloadSheet() {
    const url = URL.createObjectURL(new Blob([countSheetCsv(rows, itemLabel, blindSheet, scope)], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `count-sheet-${new Date().toISOString().slice(0, 10)}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  /** No file: a file being read is dropped; counts already typed or loaded stay. */
  async function loadSheet(file: TableFile | undefined) {
    if (!file) {
      sheetReadGeneration.current += 1
      setLoadingSheet(false)
      setSheetMessage(null)
      return
    }
    const generation = ++sheetReadGeneration.current
    setLoadingSheet(true)
    setSheetMessage(null)
    try {
      const text = await file.text()
      if (generation !== sheetReadGeneration.current) return
      const read = entriesFromSheet(text, new Set(allRows.map((row) => row.inventoryId)))
      if (!read.ok) {
        setSheetMessage(read.error)
        return
      }
      setDraft((current) => snapshotCountEntries(current, read.entries, allRows))
      const uncounted = rows.filter((row) => !read.entries[row.inventoryId] && !entries[row.inventoryId]?.trim()).length
      setSheetMessage([
        t(read.filled === 1 ? 'Loaded {count} count.' : 'Loaded {count} counts.', { count: read.filled }),
        read.unknown > 0 && t(read.unknown === 1 ? '{count} counted record is not among those here and was skipped.'
          : '{count} counted records are not among those here and were skipped.', { count: read.unknown }),
        read.unknown > 0 && read.scope && sheetScopeText(read.scope),
        uncounted > 0 && t(uncounted === 1 ? '{count} record shown has no count and stays as it is.'
          : '{count} records shown have no count and stay as they are.', { count: uncounted }),
        t('Check them, then apply.'),
      ].filter(Boolean).join(' '))
    } catch {
      if (generation === sheetReadGeneration.current) {
        setSheetMessage(t('The counted sheet could not be read. Choose the file again.'))
      }
    } finally {
      if (generation === sheetReadGeneration.current) setLoadingSheet(false)
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (countMutation.isPending || loadingSheet) return
    let input: InventoryCountInput
    if (unconfirmed && countMutation.variables) {
      // Replay the submitted operation, including rows removed since then; do not build a new partial count.
      input = countMutation.variables
    } else {
      const built = buildCountLines(entries, allRows, expectedQuantities)
      if (!built.ok) {
        setFormError(built.error)
        return
      }
      input = { note: note.trim() || undefined, lines: built.lines }
    }
    setFormError(null)
    setResult(null)
    try {
      setResult(await countMutation.mutateAsync(input))
      setDraft({ entries: {}, expectedQuantities: {} })
      setNote('')
    } catch {
      // A lost response can follow a committed count; keep the draft so the same request can be replayed.
    }
  }

  return (
    <form aria-busy={countMutation.isPending || loadingSheet} aria-label={t('Stock count')} onSubmit={(e) => void handleSubmit(e)} className="ui-stack--12">
      <p className="inspector-hint ui-flush" >
        {t('Type what is physically there. Records left blank are not counted. Applying adjusts every counted record at once, or none if one of them cannot be (for example it moved while you were counting). The first quantity seen is kept until you clear the count.')}
      </p>
      {unconfirmed && (
        <p role="status" className="inspector-hint ui-flush" >
          {t('The count result is unconfirmed. Retry Apply count with the same values before clearing or leaving this page.')}
        </p>
      )}
      <div className="ui-toolbar-end">
        <label className="ui-field ui-caption">
          <span>{t('Filter')}</span>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t('item, LOT or location')} />
        </label>
        {narrowed && (
          <label className="ui-field ui-caption">
            <span>{t('Item')}</span>
            <select aria-label={t('Item')} value={itemId} disabled={scopeLocked} onChange={(e) => { setItemId(e.target.value); setSheetMessage(null) }}>
              <option value="">{t('All items')}</option>
              {items.map((item) => <option key={item.itemId} value={item.itemId}>{itemLabel(item.itemId)}</option>)}
            </select>
          </label>
        )}
        {locations.length > 0 && (
          <label className="ui-field ui-caption">
            <span>{t('Place')}</span>
            <select aria-label={t('Place')} value={place} disabled={scopeLocked} onChange={(e) => { setPlace(e.target.value); setSheetMessage(null) }}>
              <option value="">{t('All places')}</option>
              {locations.map((one) => <option key={one.locationId} value={one.locationId}>{one.path}</option>)}
            </select>
          </label>
        )}
        <label className="ui-check-row ui-caption">
          <input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />
          <span
            title={t('Counted again after {A} days for A items, {B} for B, {C} for C and {COUNT_DUE_DAYS} for items without an ABC class (last 90 days of use)', { A: ABC_COUNT_DAYS.A, B: ABC_COUNT_DAYS.B, C: ABC_COUNT_DAYS.C, COUNT_DUE_DAYS })}
          >
            {/* Not known before anything is read. */}
            {t('Due for a count ({due})', { due: narrowed && !scoped ? '–' : due })}
          </span>
        </label>
        <label className="ui-field ui-caption ui-field--grow">
          <span>{t('Note')}</span>
          <input value={note} disabled={inputsLocked} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. monthly count, shelf A')} />
        </label>
        <span role="group" aria-label={t('Count sheet')} className="ui-group-row ui-caption">
          <button type="button" data-act="tiny" disabled={rows.length === 0} onClick={downloadSheet}>
            {t('Download count sheet')}
          </button>
          <label className="ui-check-tight">
            <input type="checkbox" checked={blindSheet} onChange={(e) => setBlindSheet(e.target.checked)} />
            {t('blind')}
          </label>
          <TableFileInput className="ui-tiny" caption={<>{t('Load counted sheet')}{' '}</>} label={t('Load counted sheet')}
            size="file" disabled={inputsLocked || !inventoriesQuery.data || (narrowed && !scoped)}
            // Made-up line under a title row: the sheet reader takes it when the columns are a count sheet's.
            accepts={(csv) => entriesFromSheet(csv, new Set(['1'])).ok} onFile={(file) => void loadSheet(file)} />
        </span>
        <button type="button" disabled={countMutation.isPending || (typed === 0 && !loadingSheet)} onClick={() => {
          sheetReadGeneration.current += 1
          setLoadingSheet(false)
          setDraft({ entries: {}, expectedQuantities: {} })
          setFormError(null)
          setResult(null)
          setSheetMessage(null)
          countMutation.reset()
        }}>{t('Clear counts')}</button>
        <button type="submit" disabled={countMutation.isPending || loadingSheet || typed === 0}>
          {countMutation.isPending ? t('Applying...') : t('Apply count ({typed})', { typed })}
        </button>
      </div>

      {loadingSheet && <p role="status" className="ui-caption ui-flush">{t('Reading counted sheet...')}</p>}
      {sheetMessage && (
        <p role="status" aria-label={t('Count sheet result')} className="ui-caption ui-flush">
          {sheetMessage}
        </p>
      )}
      {(formError || countMutation.isError) && (
        <p role="alert" className="ui-danger ui-caption ui-flush">
          {formError ?? errorMessage(countMutation.error, 'The count could not be confirmed.')}
        </p>
      )}
      {result && (
        <p role="status" className="ui-success ui-caption ui-flush">
          {t('Count applied: {adjusted} adjusted, {unchanged} already right.', { adjusted: t(result.adjusted === 1 ? '{count} record' : '{count} records', { count: result.adjusted }), unchanged: result.unchanged })}
        </p>
      )}

      {narrowed && !scoped && (
        <p role="status" className="ui-flush">
          {totalsQuery.data && t('This project has {count} stock records.', { count: totalsQuery.data.records })}{' '}
          {t('Choose an item or a place to count what is there.')}
        </p>
      )}
      {scopeLocked && typed > 0 && <p className="inspector-hint ui-flush">{t('Apply or clear these counts before choosing another item or place.')}</p>}
      {scope && inventoriesQuery.isSuccess && (!narrowed || scoped) && (
        <p aria-label={t('What is counted')} className="ui-caption ui-flush">{t('{count} shown of: {scope}', { count: rows.length, scope })}</p>
      )}
      {(inventoriesQuery.isLoading || (whole === null && totalsQuery.isPending)) && <p>{t('Loading stock...')}</p>}
      {inventoriesQuery.isError && <p className="ui-danger">{errorMessage(inventoriesQuery.error, 'Failed to load stock.')}</p>}
      <div className="ui-scroll-x" role="group" aria-label={t('Stock count')} tabIndex={0}>
      <table data-width="full" className="ui-nowrap-head">
        <thead>
          <tr className="ui-thead-row">
            <th className="ui-cell">{t('Item')}</th>
            <th className="ui-cell">{t('LOT')}</th>
            <th className="ui-cell">{t('Location')}</th>
            <th className="ui-cell ui-right">{t('On hand')}</th>
            <th className="ui-cell ui-right">{t('Reserved')}</th>
            <th className="ui-cell ui-right">{t('Counted')}</th>
            <th className="ui-cell ui-right">{t('Difference')}</th>
            <th className="ui-cell">{t('Last counted')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const difference = countDifference(entries[row.inventoryId], expectedQuantities[row.inventoryId] ?? row.quantity)
            return (
              <tr key={row.inventoryId} className="ui-row">
                <td className="ui-cell">{itemLabel(row.itemId)}</td>
                <td className="ui-cell">{row.lotNo ?? '-'}</td>
                <td className="ui-cell">{row.location ?? '-'}</td>
                <td className="ui-cell ui-right">{formatQty(row.quantity)}</td>
                <td className="ui-cell ui-right">{formatQty(row.reservedQuantity)}</td>
                <td className="ui-cell ui-right">
                  <input
                    aria-label={t('Counted {item} at {place}', { item: itemLabel(row.itemId), place: `${row.location ?? t('no location')}${row.lotNo ? ` LOT ${row.lotNo}` : ''}` })}
                    inputMode="decimal"
                    value={entries[row.inventoryId] ?? ''} disabled={inputsLocked}
                    onChange={(e) => {
                      const text = e.target.value
                      setDraft((current) => snapshotCountEntries(current, { [row.inventoryId]: text }, [row]))
                    }}
                    data-width="qty"
                  />
                  {expectedQuantities[row.inventoryId] !== undefined && expectedQuantities[row.inventoryId] !== row.quantity && (
                    <small className="ui-block ui-danger">{unconfirmed ? t('Count result unconfirmed. Retry the same count.') : t('Stock changed. Clear this count and recount.')}</small>
                  )}
                </td>
                <td
                  className="ui-cell ui-right" style={{ color: difference === null || difference === 0 ? undefined : difference < 0 ? 'var(--danger)' : 'var(--success)' }}
                >
                  {difference === null ? '' : difference === 0 ? '0' : difference > 0 ? `+${formatQty(difference)}` : formatQty(difference)}
                  {expectedQuantities[row.inventoryId] !== undefined && expectedQuantities[row.inventoryId] !== row.quantity && (
                    <small className="ui-block ui-danger">{unconfirmed ? t('Count result unconfirmed. Retry the same count.') : t('Stock changed. Clear this count and recount.')}</small>
                  )}
                </td>
                <td
                  className="ui-cell ui-nowrap-text"
                  title={`${row.lastCheckedBy ? `${t('by {name}', { name: row.lastCheckedBy })}; ` : ''}${t('counted every {days} days', { days: intervalOf(row.itemId) })}${
                    abcByItem.get(row.itemId) ? ` (${t('class {grade}', { grade: abcByItem.get(row.itemId)! })})` : ''
                  }`}
                >
                  {lastCountedLabel(row.lastCheckedAt)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      </div>
    </form>
  )
}
