import { useState } from 'react'
import { useBomRequirementsQuery } from '../../../entities/bom/api/useBoms'
import { formatQty } from '../../../shared/lib/formatQty'
import type { BomDto } from '../../../shared/types/api'
import { compareBoms, costChange, scrapLabel, type BomLineChange, type BomLineSide } from '../model/bomModel'
import { nameOf, t } from '../../../shared/i18n/t'

/**
 * "2 kg", with "· 5% scrap" when the material plans scrap (ADR-031) and "· substitute for X" when it stands in for another
 * (ADR-032); "-" when the revision has no such line.
 */
function sideText(side: BomLineSide | null, itemLabel: Map<string, string>): string {
  if (!side) return '-'
  const scrap = scrapLabel(side.scrapRate)
  const substitute = side.substituteFor ? ` · ${t('substitute for {item}', { item: itemLabel.get(side.substituteFor) ?? side.substituteFor })}` : ''
  return `${formatQty(side.quantity)} ${side.unit}${scrap ? ` · ${scrap}` : ''}${substitute}${side.optional ? ` · ${t('optional')}` : ''}`
}
const CHANGE_STYLE: Record<BomLineChange, { label: string; color?: string }> = {
  added: { label: 'added', color: 'var(--success)' },
  removed: { label: 'removed', color: 'var(--danger)' },
  changed: { label: 'changed', color: 'var(--warning)' },
  same: { label: '' },
}

/**
 * What changed between this revision and another of the same product (docs/domain/inventory-bom-lot-contract.md §5),
 * older on the left. Quantities are compared per unit of product.
 */
export function BomRevisionCompare({
  bom,
  revisions,
  itemLabel,
  productUnit,
}: {
  bom: BomDto
  /** The product's other revisions. */
  revisions: BomDto[]
  itemLabel: Map<string, string>
  /** The product's own unit code, which requirement quantities are in. */
  productUnit: string | undefined
}) {
  const [otherId, setOtherId] = useState('')
  const other = revisions.find((revision) => revision.bomId === otherId) ?? null
  const [older, newer] = other && other.bomVersion > bom.bomVersion ? [bom, other] : [other, bom]
  // Price both for the same amount of product: the newer base when it is in the product's unit, else one unit.
  const costQuantity = newer && productUnit && newer.baseUnit === productUnit ? newer.baseQuantity : 1
  const olderCost = useBomRequirementsQuery(older ? older.bomId : null, costQuantity)
  const newerCost = useBomRequirementsQuery(older && newer ? newer.bomId : null, costQuantity)
  if (revisions.length === 0) return null
  const comparison = older && newer ? compareBoms(older, newer) : null
  const changed = comparison ? comparison.lines.filter((line) => line.change !== 'same').length : 0
  let costLine = ''
  if (olderCost.isError || newerCost.isError) {
    costLine = t('The material cost could not be worked out for both revisions.')
  } else if (older && newer && olderCost.data?.materialCost != null && newerCost.data?.materialCost != null) {
    const change = costChange(olderCost.data.materialCost, newerCost.data.materialCost)
    const sign = change.delta > 0 ? '+' : ''
    const percent = change.percent === null ? '' : `, ${change.percent > 0 ? '+' : ''}${change.percent}%`
    const incomplete = olderCost.data.costComplete === false || newerCost.data.costComplete === false
    costLine =
      `${t('Material cost for {quantity}', { quantity: `${formatQty(costQuantity)} ${productUnit ?? ''}`.trim() })}: v${older.bomVersion} ${formatQty(olderCost.data.materialCost)}`
      + ` \u2192 v${newer.bomVersion} ${formatQty(newerCost.data.materialCost)} (${sign}${formatQty(change.delta)}${percent})`
      + (incomplete ? ` \u00b7 ${t('some materials have no unit cost')}` : '')
  }

  return (
    <div aria-label={t('Compare revisions')} className="ui-section--divided">
      <label className="ui-inline ui-small">
        <span>{t('Compare with')}</span>
        <select value={otherId} onChange={(e) => setOtherId(e.target.value)}>
          <option value="">{t('choose a revision')}</option>
          {revisions.map((revision) => (
            <option key={revision.bomId} value={revision.bomId}>
              v{revision.bomVersion} ({nameOf('bomStatus', revision.bomStatus.replace('_', ' '))})
            </option>
          ))}
        </select>
      </label>
      {comparison && older && newer && (
        <>
          <p className="ui-mb4 ui-follow ui-caption">
            v{older.bomVersion} → v{newer.bomVersion}: {changed === 0 ? t('no material changes') : changed === 1 ? t('{changed} material change', { changed }) : t('{changed} material changes', { changed })}
            {comparison.baseChanged &&
              ` · ${t('base {baseQuantity} {baseUnit} → {baseQuantity2} {baseUnit2}', { baseQuantity: formatQty(older.baseQuantity), baseUnit: older.baseUnit, baseQuantity2: formatQty(newer.baseQuantity), baseUnit2: newer.baseUnit })}`}
          </p>
          <table data-width="full" data-size="caption">
            <thead>
              <tr>
                <th className="ui-cell--snug ui-col-head">{t('Material')}</th>
                <th className="ui-cell--snug ui-col-head ui-right">v{older.bomVersion}</th>
                <th className="ui-cell--snug ui-col-head ui-right">v{newer.bomVersion}</th>
                <th className="ui-cell--snug"><span className="sr-only">{t('Row actions')}</span></th>
              </tr>
            </thead>
            <tbody>
              {comparison.lines.map((line) => (
                <tr key={`${line.childItemId}-${line.before?.unit ?? ''}-${line.after?.unit ?? ''}`} className="ui-row">
                  <td className="ui-cell--snug">{itemLabel.get(line.childItemId) ?? line.childItemId}</td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text">
                    {sideText(line.before, itemLabel)}
                  </td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text">
                    {sideText(line.after, itemLabel)}
                  </td>
                  <td style={{ color: CHANGE_STYLE[line.change].color }} className="ui-cell--snug ui-strong">{CHANGE_STYLE[line.change].label && t(CHANGE_STYLE[line.change].label)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {costLine && (
            <p aria-label={t('Cost change')} className="ui-flush ui-follow--snug ui-caption">
              {costLine}
            </p>
          )}
        </>
      )}
    </div>
  )
}
