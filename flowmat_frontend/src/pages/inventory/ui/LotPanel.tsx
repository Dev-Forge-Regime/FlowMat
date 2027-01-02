import { useMemo, useState, type FormEvent } from 'react'
import {
  readEveryLot, useCloseLotMutation, useCreateLotMutation, useLotPages, useLotQuery, useLotTraceQuery, useReleaseLotMutation,
  useReopenLotMutation, type LotSearch,
} from '../../../entities/inventory/api/useLots'
import { useItemStockQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { useMatchingPurchaseOrdersQuery } from '../../../entities/purchasing/api/usePurchaseOrders'
import { receiptCheckText } from '../../../entities/quality/model/standardModel'
import { QualitySection } from '../../../entities/quality/ui/QualitySection'
import { ReceiptChecklist } from '../../../entities/quality/ui/ReceiptChecklist'
import type { ItemDto, LotDto } from '../../../shared/types/api'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { LotRecall } from './LotRecall'
import { LotReleaseHistory } from './LotReleaseHistory'
import { lotsCsv } from '../model/lotExportModel'
import { ExpiryOutlook } from './ExpiryOutlook'
import { ItemScanInput } from './ItemScanInput'
import { pickableItems } from '../model/itemStatusModel'
import { lotOrigins, originText } from '../model/purchaseOrderModel'
import { t, lotStatusWord } from '../../../shared/i18n/t'
import { StatusBadge } from '../../../shared/ui/StatusBadge'
import { askConfirm } from '../../../shared/ui/ask'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { FilterChips } from '../../../shared/ui/FilterChips'
import { LoadingState, EmptyState } from '../../../shared/ui/States'

type LotFilter = Pick<LotSearch, 'status' | 'expiry' | 'receipt'>
const EMPTY_FILTER: LotFilter = { status: '', expiry: '', receipt: '' }
/** How far ahead the server's "soon" looks, in days (docs/domain/lot-expiry.md). */
const EXPIRES_SOON_DAYS = 30

/** LOTs a page at a time, newest first, found and sorted out on the server (docs/architecture/adr/ADR-103-list-paging.md). */
export function LotPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const itemLabel = useMemo(() => new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`])), [items])
  const [filter, setFilter] = useState<LotFilter>(EMPTY_FILTER)
  const search = useSearchText()
  const asked: LotSearch = { ...filter, q: search.text }
  const filtering = Object.values(asked).some(Boolean) || Boolean(search.input)
  const lotsQuery = useLotPages(projectId, asked)
  const shown = lotsQuery.data?.pages.flatMap((page) => page.items) ?? []
  const receiptChecks = new Map(lotsQuery.data?.pages.flatMap((page) => page.receiptChecks ?? []).map((one) => [one.lotId, one]))
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // The chosen LOT may be on no page shown: the outlook, a new LOT or another filter leads to it.
  const selectedQuery = useLotQuery(projectId, selectedId, shown.find((lot) => lot.lotId === selectedId))
  const [file, setFile] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })

  function clearFilter() {
    setFilter(EMPTY_FILTER)
    search.clear()
  }

  /** Every LOT the filter finds, not only the pages shown. */
  async function downloadCsv() {
    setFile({ busy: true, error: null })
    try {
      const all = await readEveryLot(projectId, asked)
      const url = URL.createObjectURL(new Blob([lotsCsv(all, (itemId) => itemLabel.get(itemId) ?? itemId)], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `lots-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
      setFile({ busy: false, error: null })
    } catch (error) {
      setFile({ busy: false, error: errorMessage(error, t('The export failed.')) })
    }
  }

  return (
    <div className="ui-split ui-split--side-380">
      <section>
        <ExpiryOutlook projectId={projectId} itemLabel={(itemId) => itemLabel.get(itemId) ?? itemId} onOpen={setSelectedId} />
        {lotsQuery.isError && <p className="ui-danger">{errorMessage(lotsQuery.error, t('Could not load the LOTs.'))}</p>}
        {lotsQuery.isSuccess && shown.length === 0 && !filtering && (
          <p className="inspector-hint">
            {t('No LOTs yet. Turn on “Track stock per LOT” for an item, then register LOTs here.')}
          </p>
        )}
        {/* Stays while a list is read, so that what is being typed is not taken away; gone only when there is nothing to find. */}
        {!(lotsQuery.isSuccess && shown.length === 0 && !filtering) && (
          <div role="search" aria-label={t('Filter LOTs')} className="ui-wrap-row ui-caption ui-mb2">
            <SearchBox label={t('Search LOTs')} placeholder={t('LOT number or item')} search={search} />
            <select value={filter.status} onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value }))} aria-label={t('LOT status')}>
              <option value="">{t('any status')}</option>
              <option value="open">{t('not closed')}</option>
              {(['available', 'reserved', 'quarantined', 'inspection_pending', 'consumed', 'closed'] as const).map((status) => (
                <option key={status} value={status}>{lotStatusWord(status)}</option>
              ))}
            </select>
            <select value={filter.expiry} onChange={(e) => setFilter((f) => ({ ...f, expiry: e.target.value as LotFilter['expiry'] }))} aria-label={t('LOT expiry')}>
              <option value="">{t('any expiry')}</option>
              <option value="expired">{t('expired')}</option>
              <option value="soon">{t('expires within {days} days', { days: EXPIRES_SOON_DAYS })}</option>
              <option value="none">{t('no expiry date')}</option>
            </select>
            <select value={filter.receipt} onChange={(e) => setFilter((f) => ({ ...f, receipt: e.target.value as LotFilter['receipt'] }))} aria-label={t('Receipt checks')}>
              <option value="">{t('any receipt checks')}</option>
              <option value="missing">{t('required receipt check missing')}</option>
              <option value="failed">{t('receipt check failed')}</option>
            </select>
            {filtering && <button type="button" data-act="tiny" onClick={clearFilter}>{t('Clear')}</button>}
            <FilterChips chips={[
              ...(search.text ? [{ key: 'text', label: t('Search: {text}', { text: search.text }), remove: search.clear }] : []),
              ...(filter.status ? [{ key: 'status', label: t('Status: {value}', { value: filter.status === 'open' ? t('not closed') : lotStatusWord(filter.status) }),
                remove: () => setFilter((f) => ({ ...f, status: '' })) }] : []),
              ...(filter.expiry ? [{ key: 'expiry', label: filter.expiry === 'expired' ? t('expired')
                : filter.expiry === 'soon' ? t('expires within {days} days', { days: EXPIRES_SOON_DAYS }) : t('no expiry date'),
                remove: () => setFilter((f) => ({ ...f, expiry: '' })) }] : []),
              ...(filter.receipt ? [{ key: 'receipt', label: filter.receipt === 'missing' ? t('required receipt check missing') : t('receipt check failed'),
                remove: () => setFilter((f) => ({ ...f, receipt: '' })) }] : []),
            ]} />
            <button type="button" disabled={shown.length === 0 || file.busy} data-act="tiny" onClick={() => void downloadCsv()}>
              {file.busy ? t('Loading...') : t('Download CSV')}
            </button>
          </div>
        )}
        {file.error && <p role="alert" className="ui-danger ui-caption">{file.error}</p>}
        {lotsQuery.isLoading && <LoadingState message={filter.receipt ? t('Checking receipt inspections...') : t('Loading LOTs...')} />}
        {lotsQuery.isSuccess && shown.length === 0 && filtering && (
          <EmptyState message={t('No LOTs match the filter.')}>
            <button type="button" onClick={clearFilter}>{t('Clear the filter')}</button>
          </EmptyState>
        )}
        {shown.length > 0 && (
          <div className="ui-scroll-x">
            <table aria-label={t('LOTs')} data-width="full" className="ui-nowrap-head">
              <thead>
                <tr className="ui-thead-row">
                  <th className="ui-cell">{t('LOT')}</th>
                  <th className="ui-cell">{t('Item')}</th>
                  <th className="ui-cell ui-right">{t('On hand')}</th>
                  <th className="ui-cell ui-right">{t('Reserved')}</th>
                  <th className="ui-cell">{t('Expiry')}</th>
                  <th className="ui-cell">{t('Status')}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((lot) => (
                  <tr
                    key={lot.lotId}
                    onClick={() => setSelectedId(lot.lotId)}
                    className="ui-row ui-click"
                    style={{ background: lot.lotId === selectedId ? 'var(--accent-bg)' : undefined }}
                  >
                    <td className="ui-cell">
                      {/* The keyboard's way in; the press reaches the row, which opens it. */}
                      <button type="button" data-tone="link" aria-label={t('Open {number}', { number: `LOT ${lot.lotNo}` })}>
                        <code className="ui-nowrap-text">{lot.lotNo}</code>
                      </button>
                      {receiptChecks.has(lot.lotId) && (
                        <div className="ui-tiny ui-caution">{receiptCheckText(receiptChecks.get(lot.lotId)!)}</div>
                      )}
                    </td>
                    <td className="ui-cell">{itemLabel.get(lot.itemId) ?? lot.itemId}</td>
                    <td className="ui-cell ui-right">{formatQty(lot.quantityOnHand)}</td>
                    <td className="ui-cell ui-right">{formatQty(lot.quantityReserved)}</td>
                    <td className="ui-cell" style={{ color: lot.expired ? 'var(--danger)' : undefined }}>
                      {lot.expiryDate ?? '-'}
                      {lot.expired && <strong className="ui-chip--text">{t('expired')}</strong>}
                    </td>
                    <td className="ui-cell"><StatusBadge kind="lot" status={lot.lotStatus} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <MoreRows query={lotsQuery} shown={shown.length} />
      </section>

      <section className="ui-section">
        {selectedId ? (selectedQuery.data
          ? <LotDetail key={selectedId} projectId={projectId} lot={selectedQuery.data} itemLabel={itemLabel} onClose={() => setSelectedId(null)} />
          : selectedQuery.isError
            ? <p role="alert" className="ui-danger">{errorMessage(selectedQuery.error, t('Could not load the LOT.'))}{' '}
              <button type="button" onClick={() => setSelectedId(null)}>{t('Register LOT')}</button></p>
            : <LoadingState message={t('Loading LOTs...')} />
        ) : (
          <CreateLotForm projectId={projectId} items={pickableItems(items.filter((item) => item.lotManageYn === 'Y'))} onCreated={setSelectedId} />
        )}
      </section>
    </div>
  )
}

function CreateLotForm({ projectId, items, onCreated }: { projectId: string; items: ItemDto[]; onCreated: (lotId: string) => void }) {
  const createMutation = useCreateLotMutation(projectId)
  const [form, setForm] = useState({ itemId: '', lotNo: '', expiryDate: '' })

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    try {
      const lot = await createMutation.mutateAsync({
        itemId: form.itemId,
        lotNo: form.lotNo.trim(),
        expiryDate: form.expiryDate || undefined,
      })
      setForm({ itemId: form.itemId, lotNo: '', expiryDate: '' })
      onCreated(lot.lotId)
    } catch {
      // Shown below.
    }
  }

  return (
    <>
      <h3 className="ui-mt0">{t('Register LOT')}</h3>
      {items.length === 0 ? (
        <p className="inspector-hint">{t('No item tracks LOTs yet. Edit an item and tick “Track stock per LOT”.')}</p>
      ) : (
        <form onSubmit={(e) => void handleSubmit(e)} className="ui-stack">
          <ItemScanInput items={items} onPick={(item) => setForm((f) => ({ ...f, itemId: item.itemId }))} />
          <label className="ui-field">
            <span>{t('Item *')}</span>
            <select value={form.itemId} onChange={(e) => setForm((f) => ({ ...f, itemId: e.target.value }))} required>
              <option value="" disabled>{t('Select item')}</option>
              {items.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
            </select>
          </label>
          <label className="ui-field">
            <span>{t('LOT number *')}</span>
            <input value={form.lotNo} onChange={(e) => setForm((f) => ({ ...f, lotNo: e.target.value }))} placeholder={t('e.g. 2026-09-A01')} required />
          </label>
          <label className="ui-field">
            <span>{t('Expiry date')}</span>
            <input type="date" value={form.expiryDate} onChange={(e) => setForm((f) => ({ ...f, expiryDate: e.target.value }))} />
          </label>
          <span className="ui-meta--tiny">
            {t('LOT numbers are unique within the project. Receive stock into the LOT from the Stock tab.')}
          </span>
          <button type="submit" disabled={createMutation.isPending}>{createMutation.isPending ? t('Saving...') : t('Register')}</button>
          {createMutation.isError && (
            <p className="ui-danger ui-caption ui-flush">{errorMessage(createMutation.error, 'Failed to register LOT.')}</p>
          )}
        </form>
      )}
    </>
  )
}

function LotDetail({
  projectId,
  lot,
  itemLabel,
  onClose,
}: {
  projectId: string
  lot: LotDto
  itemLabel: Map<string, string>
  onClose: () => void
}) {
  const [direction, setDirection] = useState<'backward' | 'forward'>('backward')
  const traceQuery = useLotTraceQuery(lot.lotId, direction)
  const closeMutation = useCloseLotMutation(projectId)
  const releaseMutation = useReleaseLotMutation(projectId)
  const reopenMutation = useReopenLotMutation(projectId)
  const stockQuery = useItemStockQuery(projectId, lot.itemId)
  // A LOT bought in names the orders it came on, back to the supplier (docs/domain/purchasing.md PO13).
  const origins = lotOrigins(useMatchingPurchaseOrdersQuery(projectId, { lotNo: lot.lotNo, itemId: lot.itemId }).data ?? [], lot)

  return (
    <>
      <div className="ui-baseline-split">
        <h3 className="ui-mt0"><code>{lot.lotNo}</code></h3>
        <button type="button" onClick={onClose} data-tone="ghost" data-act="end">{t('Register LOT')}</button>
      </div>
      <p className="ui-small ui-mb6">
        {itemLabel.get(lot.itemId) ?? lot.itemId} ·{' '}
        <StatusBadge kind="lot" status={lot.lotStatus} />
      </p>
      <p className="ui-caption ui-note">
        {t('{onHand} on hand, {reserved} reserved', { onHand: formatQty(lot.quantityOnHand), reserved: formatQty(lot.quantityReserved) })}
        {lot.productionRunId ? ` · ${t('produced by a run')}` : ''}
        {lot.lotStatus === 'quarantined' ? ` · ${t('release it from the Stock tab')}` : ''}
        {lot.lotStatus === 'inspection_pending'
          ? ` · ${t('held until its receipt checks pass: record them below, then Release LOT')}`
          : ''}
        {lot.expired ? ` · ${t('expired {expiryDate}: it cannot go into production or be reserved; issue it to scrap it', { expiryDate: lot.expiryDate ?? '' })}` : ''}
      </p>
      {origins.length > 0 && (
        <ul aria-label={t('LOT origin')} className="ui-caption ui-bullets">
          {origins.map((origin, index) => <li key={index}>{originText(origin)}</li>)}
        </ul>
      )}

      {lot.lotStatus !== 'closed' && (
        <button
          type="button"
          disabled={closeMutation.isPending || lot.quantityOnHand !== 0}
          title={lot.quantityOnHand !== 0 ? t('Only an empty LOT can be closed.') : undefined}
          onClick={() => {
            void askConfirm({ message: t('Close LOT {lot}? It can no longer take any stock movement.', { lot: lot.lotNo }), action: t('Close LOT'), danger: true }).then((yes) => { if (yes) closeMutation.mutate(lot.lotId) })
          }}
          data-gap="below"
        >
          {t('Close LOT')}
        </button>
      )}
      {closeMutation.isError && (
        <p className="ui-danger ui-caption">{errorMessage(closeMutation.error, 'Failed to close LOT.')}</p>
      )}
      {lot.lotStatus === 'inspection_pending' && (
        <button type="button" disabled={releaseMutation.isPending} data-gap="below-inline"
          onClick={() => {
            releaseMutation.reset()
            releaseMutation.mutate(lot.lotId)
          }}>
          {releaseMutation.isPending ? t('Releasing...') : t('Release LOT')}
        </button>
      )}
      {lot.lotStatus === 'closed' && (
        <button type="button" disabled={reopenMutation.isPending} data-gap="below"
          onClick={() => {
            void askConfirm({ message: t('Reopen LOT {lot}? It can take stock again.', { lot: lot.lotNo }), action: t('Reopen LOT') }).then((yes) => { if (yes) reopenMutation.mutate(lot.lotId) })
          }}>
          {t('Reopen LOT')}
        </button>
      )}
      {releaseMutation.isError && (
        <p role="alert" className="ui-danger ui-caption">{errorMessage(releaseMutation.error, 'Failed to release LOT.')}</p>
      )}
      {releaseMutation.data?.checkedStandards === 0 && (
        <p role="status" className="ui-caption">
          {t('Released without checks: this item has no required receipt standard. Add one under Quality → Inspection standards to check its next LOTs.')}
        </p>
      )}
      <LotReleaseHistory lotId={lot.lotId} />
      {reopenMutation.isError && (
        <p role="alert" className="ui-danger ui-caption">{errorMessage(reopenMutation.error, 'Failed to reopen LOT.')}</p>
      )}

      <div role="tablist" className="ui-toolbar-6">
        {(['backward', 'forward'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={direction === value}
            onClick={() => setDirection(value)}
            style={{ fontWeight: direction === value ? 600 : 400, opacity: direction === value ? 1 : 0.65 }}
          >
            {value === 'backward' ? t('Made from') : t('Used in')}
          </button>
        ))}
      </div>
      {traceQuery.isLoading && <p className="ui-caption">{t('Tracing...')}</p>}
      {traceQuery.isError && <p className="ui-danger ui-caption">{errorMessage(traceQuery.error, 'Trace failed.')}</p>}
      {traceQuery.data && traceQuery.data.nodes.length === 0 && (
        <p className="inspector-hint ui-caption" >
          {direction === 'backward' ? t('No material LOTs recorded for this LOT.') : t('This LOT has not gone into any other LOT.')}
        </p>
      )}
      <ul className="ui-plain-list">
        {traceQuery.data?.nodes.map((node) => (
          <li key={`${node.lot.lotId}-${node.viaLotId}`} style={{ padding: '4px 0', paddingLeft: (node.depth - 1) * 16 }}>
            <span className="ui-faint">{direction === 'backward' ? '↳ ' : '→ '}</span>
            <code>{node.lot.lotNo}</code> {itemLabel.get(node.lot.itemId) ?? node.lot.itemId}
            <span className="inv-level ui-caption"><StatusBadge kind="lot" status={node.lot.lotStatus} /></span>
            {node.consumedQty !== null && (
              <span className="ui-meta--faint ui-caption"> · {t('used {quantity}', { quantity: `${formatQty(node.consumedQty)} ${node.unit ?? ''}` })}</span>
            )}
          </li>
        ))}
      </ul>

      <LotRecall key={lot.lotId} projectId={projectId} lot={lot} />

      <section aria-label={t('LOT quality')} className="ui-section--divided">
        <h4 className="ui-mb4">{t('Quality')}</h4>
        <ReceiptChecklist projectId={projectId} lotId={lot.lotId} itemId={lot.itemId} />
        <QualitySection
          projectId={projectId}
          filter={{ lotId: lot.lotId }}
          targets={[{ key: `lot:${lot.lotId}`, itemId: lot.itemId, lotId: lot.lotId, direction: 'lot' }]}
          targetLabel={() => lot.lotNo}
          productionRunId={null}
          itemLabel={(itemId) => itemLabel.get(itemId) ?? itemId}
          emptyHint=""
          stock={stockQuery.data ?? []}
        />
      </section>
    </>
  )
}
