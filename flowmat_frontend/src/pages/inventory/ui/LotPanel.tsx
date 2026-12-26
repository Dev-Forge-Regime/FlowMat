import { useMemo, useState, type FormEvent } from 'react'
import {
  useCloseLotMutation, useCreateLotMutation, useLotTraceQuery, useLotsQuery, useReleaseLotMutation, useReopenLotMutation,
} from '../../../entities/inventory/api/useLots'
import { useInventoriesQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { useMatchingPurchaseOrdersQuery } from '../../../entities/purchasing/api/usePurchaseOrders'
import { useInspectionStandardsQuery } from '../../../entities/quality/api/useInspectionStandards'
import { useQualityInspectionsQuery } from '../../../entities/quality/api/useQuality'
import { receiptCheckCounts, receiptCheckText } from '../../../entities/quality/model/standardModel'
import { QualitySection } from '../../../entities/quality/ui/QualitySection'
import { ReceiptChecklist } from '../../../entities/quality/ui/ReceiptChecklist'
import type { ItemDto, LotDto } from '../../../shared/types/api'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { EMPTY_LOT_FILTER, EXPIRES_SOON_DAYS, filterLots, type LotFilter } from '../model/listFilterModel'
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
import { FilterChips } from '../../../shared/ui/FilterChips'
import { LoadingState, EmptyState } from '../../../shared/ui/States'

export function LotPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const lotsQuery = useLotsQuery(projectId)
  // The same list from render to render until the query changes, so what is worked out from it is not redone each time.
  const lots = useMemo(() => lotsQuery.data ?? [], [lotsQuery.data])
  const itemLabel = useMemo(() => new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`])), [items])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = lots.find((lot) => lot.lotId === selectedId) ?? null
  const [filter, setFilter] = useState<LotFilter>(EMPTY_LOT_FILTER)
  // Receipt checks are worked out only while the filter asks for them, since that reads every inspection of the project.
  const [receipt, setReceipt] = useState<'any' | 'missing' | 'failed'>('any')
  const checking = receipt !== 'any'
  const standardsQuery = useInspectionStandardsQuery(projectId, checking)
  const inspectionsQuery = useQualityInspectionsQuery(projectId, {}, checking)
  const receiptCounts = useMemo(
    () => (checking && standardsQuery.data && inspectionsQuery.data
      ? receiptCheckCounts(lots, standardsQuery.data, inspectionsQuery.data)
      : null),
    [checking, lots, standardsQuery.data, inspectionsQuery.data],
  )
  const shown = filterLots(lots, filter, (itemId) => itemLabel.get(itemId) ?? itemId).filter((lot) => {
    if (!receiptCounts) return true
    const counts = receiptCounts.get(lot.lotId)
    return receipt === 'missing' ? (counts?.missing ?? 0) > 0 : (counts?.failed ?? 0) > 0
  })

  return (
    <div className="ui-split ui-split--side-380">
      <section>
        {lotsQuery.isLoading && <LoadingState message={t('Loading LOTs...')} />}
        {lotsQuery.isError && <p className="ui-danger">{errorMessage(lotsQuery.error, 'Failed to load LOTs.')}</p>}
        {!lotsQuery.isLoading && lots.length === 0 && (
          <p className="inspector-hint">
            {t('No LOTs yet. Turn on “Track stock per LOT” for an item, then register LOTs here.')}
          </p>
        )}
        <ExpiryOutlook projectId={projectId} lots={lots} itemLabel={(itemId) => itemLabel.get(itemId) ?? itemId} onOpen={setSelectedId} />
        {lots.length > 0 && (
          <div role="search" aria-label={t('Filter LOTs')} className="ui-wrap-row ui-caption ui-mb2">
            <input
              value={filter.text}
              onChange={(e) => setFilter((f) => ({ ...f, text: e.target.value }))}
              placeholder={t('LOT number or item')}
              aria-label={t('Search LOTs')}
            />
            <select value={filter.status} onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value as LotFilter['status'] }))} aria-label={t('LOT status')}>
              <option value="all">{t('any status')}</option>
              <option value="open">{t('not closed')}</option>
              {(['available', 'reserved', 'quarantined', 'inspection_pending', 'consumed', 'closed'] as const).map((status) => (
                <option key={status} value={status}>{lotStatusWord(status)}</option>
              ))}
            </select>
            <select value={filter.expiry} onChange={(e) => setFilter((f) => ({ ...f, expiry: e.target.value as LotFilter['expiry'] }))} aria-label={t('LOT expiry')}>
              <option value="any">{t('any expiry')}</option>
              <option value="expired">{t('expired')}</option>
              <option value="soon">{t('expires within {days} days', { days: EXPIRES_SOON_DAYS })}</option>
              <option value="none">{t('no expiry date')}</option>
            </select>
            <select value={receipt} onChange={(e) => setReceipt(e.target.value as typeof receipt)} aria-label={t('Receipt checks')}>
              <option value="any">{t('any receipt checks')}</option>
              <option value="missing">{t('required receipt check missing')}</option>
              <option value="failed">{t('receipt check failed')}</option>
            </select>
            {checking && !receiptCounts && <span className="inspector-hint">{t('Checking receipt inspections...')}</span>}
            {shown.length !== lots.length && (
              <span className="inspector-hint">
                {t('{shown} of {all}', { shown: shown.length, all: lots.length })}{' '}
                <button type="button" data-act="tiny" onClick={() => {
                  setFilter(EMPTY_LOT_FILTER)
                  setReceipt('any')
                }}>{t('Clear')}</button>
              </span>
            )}
            <FilterChips chips={[
              ...(filter.text.trim() ? [{ key: 'text', label: t('Search: {text}', { text: filter.text.trim() }),
                remove: () => setFilter((f) => ({ ...f, text: '' })) }] : []),
              ...(filter.status !== 'all' ? [{ key: 'status', label: t('Status: {value}', { value: filter.status === 'open' ? t('not closed') : lotStatusWord(filter.status) }),
                remove: () => setFilter((f) => ({ ...f, status: 'all' })) }] : []),
              ...(filter.expiry !== 'any' ? [{ key: 'expiry', label: filter.expiry === 'expired' ? t('expired')
                : filter.expiry === 'soon' ? t('expires within {days} days', { days: EXPIRES_SOON_DAYS }) : t('no expiry date'),
                remove: () => setFilter((f) => ({ ...f, expiry: 'any' })) }] : []),
              ...(receipt !== 'any' ? [{ key: 'receipt', label: receipt === 'missing' ? t('required receipt check missing') : t('receipt check failed'),
                remove: () => setReceipt('any') }] : []),
            ]} />
            <button
              type="button"
              disabled={shown.length === 0}
              data-act="tiny"
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob([lotsCsv(shown, (itemId) => itemLabel.get(itemId) ?? itemId)], { type: 'text/csv;charset=utf-8' }),
                )
                const link = document.createElement('a')
                link.href = url
                link.download = `lots-${new Date().toISOString().slice(0, 10)}.csv`
                link.click()
                URL.revokeObjectURL(url)
              }}
            >
              {t('Download CSV')}
            </button>
          </div>
        )}
        {lots.length > 0 && shown.length === 0 && !(checking && !receiptCounts) && (
          <EmptyState message={t('No LOTs match the filter.')}>
            <button type="button" onClick={() => {
              setFilter(EMPTY_LOT_FILTER)
              setReceipt('any')
            }}>{t('Clear the filter')}</button>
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
                      <code className="ui-nowrap-text">{lot.lotNo}</code>
                      {receiptCounts?.has(lot.lotId) && (
                        <div className="ui-tiny ui-caution">
                          {receiptCheckText(receiptCounts.get(lot.lotId) ?? { missing: 0, failed: 0 })}
                        </div>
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
      </section>

      <section className="ui-section">
        {selected ? (
          <LotDetail key={selected.lotId} projectId={projectId} lot={selected} itemLabel={itemLabel} onClose={() => setSelectedId(null)} />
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
  const inventoriesQuery = useInventoriesQuery(projectId)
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
          stock={inventoriesQuery.data ?? []}
        />
      </section>
    </>
  )
}
