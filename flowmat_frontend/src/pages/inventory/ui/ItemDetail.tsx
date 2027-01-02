import { dateLocale } from '../../../shared/lib/dateLocale'
import { ItemSetupAttributesPanel } from './ItemSetupAttributesPanel'
import { ItemDisposalCostPanel } from './ItemDisposalCostPanel'
import { useBomWhereUsedQuery, useBomsQuery, useBuildableBomsQuery } from '../../../entities/bom/api/useBoms'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useItemCostHistoryQuery } from '../../../entities/catalog/api/useItemCostHistory'
import { isActiveItem } from '../model/itemStatusModel'
import { useItemStockQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { useLedgerSearchQuery } from '../../../entities/inventory/api/useLedgerSearch'
import { useItemLotsQuery } from '../../../entities/inventory/api/useLots'
import { useStockAnalysisQuery } from '../../../entities/inventory/api/useStockAnalysis'
import { useStockWasteQuery } from '../../../entities/inventory/api/useStockWaste'
import { useDefectsQuery, useQualityInspectionsQuery } from '../../../entities/quality/api/useQuality'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ItemDto } from '../../../shared/types/api'
import { costChangeText, summariseItemStock } from '../model/itemDetailModel'
import { itemInfoLines } from '../model/itemInfoModel'
import { coverLabel, idleLabel } from '../model/stockAnalysisModel'
import { t, nameOf, lotStatusWord } from '../../../shared/i18n/t'

/**
 * One item at a glance: its master data, where its stock is, its LOTs, the BOMs that make it or use it, the last 30
 * days of use and its latest movements. Everything comes from the lists the other tabs use.
 */
export function ItemDetail({
  projectId,
  item,
  unit,
  onEdit,
  onClose,
}: {
  projectId: string
  item: ItemDto
  unit: string
  onEdit: () => void
  onClose: () => void
}) {
  const inventoriesQuery = useItemStockQuery(projectId, item.itemId)
  const lotsQuery = useItemLotsQuery(projectId, item.itemId)
  const bomsQuery = useBomsQuery(projectId)
  const whereUsedQuery = useBomWhereUsedQuery(projectId, item.itemId)
  // What the approved BOM for this product could make from usable stock now.
  const canMake = useBuildableBomsQuery(projectId).data?.find((entry) => entry.targetItemId === item.itemId)
  const itemCodes = new Map((useItemsQuery(projectId).data ?? []).map((other) => [other.itemId, other.itemCode]))
  const analysisQuery = useStockAnalysisQuery(projectId, 30)
  const waste = useStockWasteQuery(projectId, 30).data?.lines.find((line) => line.itemId === item.itemId)
  const ledgerQuery = useLedgerSearchQuery(projectId, { itemId: item.itemId }, 10)
  const inspectionsQuery = useQualityInspectionsQuery(projectId, { itemId: item.itemId })
  const defectsQuery = useDefectsQuery(projectId, { itemId: item.itemId })
  const costHistory = useItemCostHistoryQuery(projectId, item.itemId).data ?? []

  const records = inventoriesQuery.data ?? []
  const stock = summariseItemStock(records, item.itemId)
  const lots = lotsQuery.data ?? []
  const makes = (bomsQuery.data ?? []).filter((bom) => bom.targetItemId === item.itemId)
  const usedIn = whereUsedQuery.data ?? []
  const use = analysisQuery.data?.lines.find((line) => line.itemId === item.itemId)
  const movements = ledgerQuery.data?.pages[0]?.items ?? []
  const inspections = inspectionsQuery.data ?? []
  const failed = inspections.filter((inspection) => inspection.resultStatus === 'fail').length
  const defects = defectsQuery.data ?? []
  const openDefects = defects.filter((defect) => !defect.resolved).length

  return (
    <section
      aria-label={t('Item {itemCode}', { itemCode: item.itemCode })}
      className="ui-record ui-grid ui-form--spaced"
    >
      <div className="ui-title-row">
        <h2 className="ui-as-h3 ui-flush ui-small">
          <code>{item.itemCode}</code> {item.itemName}
        </h2>
        <span className="ui-inline-flex">
          <button type="button" onClick={onEdit} data-act="end">
            {t('Edit')}
          </button>
          <button type="button" onClick={onClose} data-act="end" data-tone="ghost">
            {t('Close')}
          </button>
        </span>
      </div>
      <p className="ui-flush ui-dim8">
        {nameOf('itemType', item.itemType)} · {item.resourceCategory ? nameOf('category', item.resourceCategory) : ''} · {unit || t('no unit')} ·{' '}
        {isActiveItem(item) ? (
          nameOf('itemStatus', item.itemStatus)
        ) : (
          <span className="ui-warning" title={t('Its stock can still be used up (docs/domain/item-status.md)')}>
            {nameOf('itemStatus', item.itemStatus)}{t(': no new stock, BOM use or work orders')}
          </span>
        )}
        {item.lotManageYn === 'Y' ? ' ' + t('· LOT-tracked') : ''}
        {item.unitCost != null ? ` · ${t('unit cost {unitCost}', { unitCost: formatQty(item.unitCost) })}` : ''}
        {item.purchaseUnit ? ` · ${t('bought in {purchaseUnit} of {purchaseUnitQty} {unit}', { purchaseUnit: item.purchaseUnit, purchaseUnitQty: formatQty(item.purchaseUnitQty), unit })}` : ''}
        {item.safetyStockQty ? ` · ${t('safety stock {safetyStockQty}', { safetyStockQty: formatQty(item.safetyStockQty) })}` : ''}
        {item.leadTimeDays != null ? ` · ${t('lead time {leadTimeDays} d', { leadTimeDays: item.leadTimeDays })}` : ''}
      </p>
      {itemInfoLines(item.details).length > 0 && (
        <dl aria-label={t('Item details')} className="ui-facts">
          {itemInfoLines(item.details).map((line) => (
            <div key={line.label}>
              <dt>{line.label}</dt>
              <dd>{line.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <ItemSetupAttributesPanel itemId={item.itemId} projectId={projectId} />
      <ItemDisposalCostPanel itemId={item.itemId} unit={unit} />

      {costHistory.length > 0 && (
        <div aria-label={t('Unit cost history')} className="ui-ruled">
          <strong>{t('Unit cost history')}</strong>
          <ul className="ui-list ui-under">
            {costHistory.slice(0, 5).map((change, index) => (
              <li key={`${change.changedAt}-${index}`}>
                {costChangeText(change, formatQty)}{' '}
                <span className="inspector-hint">· {change.changedBy} · {new Date(change.changedAt).toLocaleString(dateLocale())}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div aria-label={t('Item stock')} className="ui-ruled">
        <strong>{t('Stock')}</strong>{' '}
        {stock.records === 0 ? (
          <span className="inspector-hint">{t('no stock records')}</span>
        ) : (
          <span>
            {t('{quantity} on hand in {records} at {places}', {
              quantity: `${formatQty(stock.onHand)} ${unit}`,
              records: t(stock.records === 1 ? '{count} record' : '{count} records', { count: stock.records }),
              places: t(stock.locations === 1 ? '{count} place' : '{count} places', { count: stock.locations }),
            })}
            {stock.reserved ? `, ${t('{quantity} reserved', { quantity: formatQty(stock.reserved) })}` : ''}
            {stock.quarantined ? <span className="ui-warning">, {t('{quantity} quarantined', { quantity: formatQty(stock.quarantined) })}</span> : ''}
          </span>
        )}
        {records.length > 0 && (
          <div className="ui-scroll-x" role="group" aria-label={t('Stock')} tabIndex={0}>
            <table data-size="caption" data-gap="above-tight">
              <tbody>
                {records.map((row) => (
                  <tr key={row.inventoryId}>
                    <td className="inv-cell-dense">{row.location ?? t('no location')}</td>
                    <td className="inv-cell-dense">{row.lotNo ? `LOT ${row.lotNo}` : ''}</td>
                    <td className="inv-cell-dense ui-right ui-nowrap-text">{formatQty(row.quantity)}</td>
                    <td className="inv-cell-dense ui-dim">{nameOf('inventoryStatus', row.inventoryStatus)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {item.lotManageYn === 'Y' && (
        <div aria-label={t('Item LOTs')} className="ui-ruled">
          <strong>{t('LOTs')}</strong> {lots.length === 0 && <span className="inspector-hint">{t('none registered')}</span>}
          {lots.slice(0, 8).map((lot) => (
            <span key={lot.lotId} style={{ marginLeft: 8, color: lot.expired ? 'var(--danger)' : undefined }}>
              <code>{lot.lotNo}</code> {formatQty(lot.quantityOnHand)} · {lotStatusWord(lot.lotStatus)}
              {lot.expiryDate ? ` · ${t('exp {expiryDate}', { expiryDate: lot.expiryDate })}` : ''}
            </span>
          ))}
          {lots.length > 8 && <span className="inspector-hint"> {t('and {count} more on the LOTs tab', { count: lots.length - 8 })}</span>}
        </div>
      )}

      <div aria-label={t('Item BOMs')} className="ui-ruled">
        <strong>{t('BOMs')}</strong>{' '}
        {makes.length === 0 && usedIn.length === 0 && <span className="inspector-hint">{t('not in any BOM')}</span>}
        {makes.length > 0 && (
          <span>{t('made by {boms}', { boms: makes.map((bom) => `${bom.bomName} v${bom.bomVersion} (${nameOf('bomStatus', bom.bomStatus.replace('_', ' '))})`).join(', ') })}</span>
        )}
        {canMake && canMake.buildable != null && (
          <span aria-label={t('Item can make')} style={{ color: Number(canMake.buildable) > 0 ? undefined : 'var(--danger)' }}>
            {' '}· {t('stock can make {quantity} now', { quantity: `${formatQty(canMake.buildable)} ${canMake.targetUnit}` })}
            {canMake.limitingItemId ? ` (${t('{item} runs out first', { item: itemCodes.get(canMake.limitingItemId) ?? canMake.limitingItemId })})` : ''}
          </span>
        )}
        {makes.length > 0 && usedIn.length > 0 && ' · '}
        {usedIn.length > 0 && (
          <span>
            {t('used in')}{' '}
            {usedIn
              .map((line) => `${line.targetItemCode ?? line.targetItemId} ${line.bomName} v${line.bomVersion} (${formatQty(line.lineQuantity)} ${line.lineUnit})`)
              .join(', ')}
          </span>
        )}
      </div>

      <div aria-label={t('Item use')} className="ui-ruled">
        <strong>{t('Last 30 days')}</strong>{' '}
        {use ? (
          <span>
            {t('used {quantity}, lasts {cover}, idle {idle}', { quantity: `${formatQty(use.consumedQuantity)} ${unit}`, cover: coverLabel(use), idle: idleLabel(use.idleDays) })}
            {use.abcClass ? `, ${t('class {abc}', { abc: use.abcClass })}` : ''}
          </span>
        ) : (
          <span className="inspector-hint">{t('no stock and no use')}</span>
        )}
        {waste && (
          <span aria-label={t('Item waste')} className="ui-warning">
            {' '}· {t('lost {quantity}', { quantity: `${formatQty(waste.total)} ${unit}` })}
            {' '}({[
              waste.expired ? t('{quantity} expired', { quantity: formatQty(waste.expired) }) : null,
              waste.defect ? t('{quantity} defective', { quantity: formatQty(waste.defect) }) : null,
              waste.countLoss ? t('{quantity} short at counts', { quantity: formatQty(waste.countLoss) }) : null,
            ].filter(Boolean).join(', ')})
            {waste.value !== null ? `, ${t('worth {value}', { value: formatQty(waste.value) })}` : ''}
          </span>
        )}
      </div>

      <div aria-label={t('Item quality')} className="ui-ruled">
        <strong>{t('Quality')}</strong>{' '}
        {inspections.length === 0 && defects.length === 0 ? (
          <span className="inspector-hint">{t('no inspections or defects')}</span>
        ) : (
          <span>
            {t(inspections.length === 1 ? '{count} inspection' : '{count} inspections', { count: inspections.length })}
            {failed > 0 && <span className="ui-danger"> ({t('{count} failed', { count: failed })})</span>}
            {inspections[0] && `, ${t('latest {type} {result} on {date}', { type: inspections[0].inspectionType, result: nameOf('inspectionResult', inspections[0].resultStatus), date: new Date(inspections[0].inspectedAt).toLocaleDateString(dateLocale()) })}`}
            {' · '}
            {t(defects.length === 1 ? '{count} defect' : '{count} defects', { count: defects.length })}
            {openDefects > 0 && <span className="ui-warning"> ({t('{count} open', { count: openDefects })})</span>}
          </span>
        )}
      </div>

      <div aria-label={t('Item movements')} className="ui-ruled">
        <strong>{t('Latest movements')}</strong> {movements.length === 0 && <span className="inspector-hint">{t('none yet')}</span>}
        {movements.length > 0 && (
          <div className="ui-scroll-x" role="group" aria-label={t('Latest movements')} tabIndex={0}>
            <table data-size="caption" data-gap="above-tight">
              <tbody>
                {movements.map((movement) => (
                  <tr key={movement.inventoryTransactionId}>
                    <td className="inv-cell-dense ui-dim ui-nowrap-text">
                      {movement.createdAt ? new Date(movement.createdAt).toLocaleString(dateLocale()) : ''}
                    </td>
                    <td className="inv-cell-dense">{nameOf('ledgerType', movement.transactionType)}</td>
                    <td className="inv-cell-dense ui-right ui-nowrap-text" style={{ color: movement.quantityDelta < 0 ? 'var(--danger)' : movement.quantityDelta > 0 ? 'var(--success)' : undefined }}>
                      {movement.quantityDelta > 0 ? '+' : ''}
                      {formatQty(movement.quantityDelta)}
                    </td>
                    <td className="inv-cell-dense ui-right ui-nowrap-text ui-dim">→ {formatQty(movement.quantityAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
