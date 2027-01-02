import { useState } from 'react'
import { AsOfInput } from './AsOfInput'
import { useBomWhereUsedQuery, useBomWhereUsedTreeQuery } from '../../../entities/bom/api/useBoms'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { lineTypeTag } from '../model/bomLineTypeModel'
import type { ItemDto } from '../../../shared/types/api'
import { t } from '../../../shared/i18n/t'

/**
 * Where an item is used: every BOM revision that has it as a line, approved first. Answers "what does changing or
 * dropping this material affect?". Clicking a row opens that BOM.
 */
export function BomWhereUsed({
  projectId,
  items,
  onOpen,
}: {
  projectId: string
  items: ItemDto[]
  onOpen: (bomId: string) => void
}) {
  const [itemId, setItemId] = useState('')
  const [allLevels, setAllLevels] = useState(false)
  const whereUsedQuery = useBomWhereUsedQuery(projectId, !allLevels && itemId ? itemId : null)
  const rows = whereUsedQuery.data ?? []

  return (
    <section aria-label={t('Where used')} className="ui-section--divided ui-follow">
      <h4 className="ui-mb6">{t('Where is a material used?')}</h4>
      <label className="ui-field ui-caption ui-field--narrow">
        <span>{t('Material')}</span>
        <select value={itemId} onChange={(e) => setItemId(e.target.value)}>
          <option value="">{t('Choose an item...')}</option>
          {items.map((item) => (
            <option key={item.itemId} value={item.itemId}>
              {item.itemCode} · {item.itemName}
            </option>
          ))}
        </select>
      </label>
      <label className="ui-inline--caption ui-mt1">
        <input type="checkbox" checked={allLevels} onChange={(e) => setAllLevels(e.target.checked)} />
        <span>{t('All levels, through approved sub-assemblies up to the top products')}</span>
      </label>
      {allLevels && itemId && <WhereUsedAllLevels projectId={projectId} itemId={itemId} onOpen={onOpen} />}
      {!allLevels && whereUsedQuery.isError && (
        <p className="ui-danger ui-caption">{errorMessage(whereUsedQuery.error, t('Failed to look it up.'))}</p>
      )}
      {!allLevels && itemId && !whereUsedQuery.isLoading && rows.length === 0 && (
        <p className="inspector-hint">{t('No BOM uses this item.')}</p>
      )}
      {!allLevels && rows.length > 0 && (
        <table aria-label={t('Where is a material used?')} data-width="full" data-gap="above">
          <thead>
            <tr className="ui-thead-row">
              <th className="ui-cell">{t('Product')}</th>
              <th className="ui-cell">{t('BOM')}</th>
              <th className="ui-cell">{t('Status')}</th>
              <th className="ui-cell ui-right">{t('Uses')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={row.bomLineId}
                onClick={() => onOpen(row.bomId)}
                style={{ borderBottom: '1px solid var(--border)', cursor: 'pointer', opacity: row.bomStatus === 'retired' ? 0.6 : 1 }}
              >
                <td className="ui-cell">
                  {row.targetItemCode ?? row.targetItemId}
                  {row.targetItemName ? ` · ${row.targetItemName}` : ''}
                </td>
                <td className="ui-cell">
                  <code>v{row.bomVersion}</code> {row.bomName}
                </td>
                <td className="ui-cell">{row.bomStatus.replace('_', ' ')}</td>
                <td className="ui-cell ui-right">
                  {lineTypeTag(row.lineType) ? t('gives off') + ' ' : ''}
                  {t('{line} per {base}', { line: `${formatQty(row.lineQuantity)} ${row.lineUnit}`, base: `${formatQty(row.baseQuantity)} ${row.baseUnit}` })}
                  {lineTypeTag(row.lineType) && <span className="inspector-hint"> ({lineTypeTag(row.lineType)})</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

/**
 * The item's uses at every level through approved BOMs (docs/domain/multi-level-bom.md "다단계 역전개"): first the top
 * products and how much of the item one of them takes, then every route, indented by level.
 */
function WhereUsedAllLevels({ projectId, itemId, onOpen }: { projectId: string; itemId: string; onOpen: (bomId: string) => void }) {
  const [on, setOn] = useState('')
  return (
    <div className="ui-follow">
      <AsOfInput label={t('Where used as of')} value={on} onChange={setOn} />
      <WhereUsedTree projectId={projectId} itemId={itemId} on={on} onOpen={onOpen} />
    </div>
  )
}

function WhereUsedTree({ projectId, itemId, on, onOpen }: {
  projectId: string; itemId: string; on: string; onOpen: (bomId: string) => void
}) {
  const treeQuery = useBomWhereUsedTreeQuery(projectId, itemId, on)
  const tree = treeQuery.data
  if (treeQuery.isError) {
    return <p className="ui-danger ui-caption">{errorMessage(treeQuery.error, t('Failed to look it up.'))}</p>
  }
  if (!tree) return null
  if (tree.uses.length === 0) {
    return <p className="inspector-hint">{t('No approved BOM uses this item.')}</p>
  }
  const unit = tree.unit ?? ''
  return (
    <div aria-label={t('Where used at all levels')} className="ui-follow ui-small">
      <p className="ui-mb6">
        <strong>{t('Top products:')}</strong>{' '}
        {tree.topProducts
          .map((top) =>
            `${top.itemCode} needs ${top.perUnit == null ? '?' : formatQty(top.perUnit)} ${unit} per ${top.unit ?? 'unit'}`
            + (top.routes > 1 ? ` (${top.routes} routes)` : '')
            + (top.levels > 1 ? ` · ${top.levels} levels` : ''),
          )
          .join('; ')}
      </p>
      <table data-width="full">
        <thead>
          <tr className="ui-thead-row">
            <th className="ui-cell">{t('Used in')}</th>
            <th className="ui-cell ui-right">{t('BOM line')}</th>
            <th className="ui-cell ui-right">{t('{item} per product', { item: tree.itemCode })}</th>
          </tr>
        </thead>
        <tbody>
          {tree.uses.map((use) => (
            <tr
              key={use.path.join('>') + use.bomId}
              onClick={() => onOpen(use.bomId)}
              title={use.path.join(' → ')}
              className="ui-row ui-click"
            >
              <td className="ui-cell" style={{ paddingLeft: 6 + (use.level - 1) * 18 }}>
                {use.level > 1 && <span className="ui-faint">↳ </span>}
                {/* The keyboard's way in; the press reaches the row, which opens it. */}
                <button type="button" data-tone="link">
                  {use.productItemCode}
                  {use.productItemName ? ` · ${use.productItemName}` : ''} <code>v{use.bomVersion}</code>
                </button>
                {use.topLevel && <span className="inspector-hint"> {t('· top')}</span>}
              </td>
              <td className="ui-cell ui-right">
                {use.level > 1 ? `${use.materialItemCode} ` : ''}
                {t('{line} per {base}', { line: `${formatQty(use.lineQuantity)} ${use.lineUnit}`, base: `${formatQty(use.baseQuantity)} ${use.baseUnit}` })}
              </td>
              <td className="ui-cell ui-right">
                {use.perProductUnit == null ? '?' : `${formatQty(use.perProductUnit)} ${unit}`}
                {use.productUnit ? ` / ${use.productUnit}` : ''}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {tree.problems.length > 0 && (
        <p role="note" className="ui-warning ui-feedback ui-under">{t('Not converted: {problems}', { problems: tree.problems.join('; ') })}</p>
      )}
    </div>
  )
}
