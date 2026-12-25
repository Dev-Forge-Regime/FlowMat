import { useState } from 'react'
import { useBomExplosionQuery } from '../../../entities/bom/api/useBomExplosion'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { explosionSummary } from '../model/bomExplosionModel'
import { AsOfInput } from './AsOfInput'
import { t } from '../../../shared/i18n/t'

/**
 * The materials an approved BOM needs through all levels (docs/domain/multi-level-bom.md): the tree, each sub-assembly
 * with the materials of its own approved BOM under it, and the bought materials added up with their cost. Gross: stock
 * is not taken off.
 */
export function BomExplosion({ bomId, quantity }: { bomId: string; quantity: number }) {
  const [on, setOn] = useState('')
  const query = useBomExplosionQuery(bomId, quantity, on)
  const explosion = query.data

  return (
    <details className="ui-fold-more">
      <summary className="ui-click ui-small">{t('Through sub-assemblies (all levels)')}</summary>
      <AsOfInput label={t('Explosion as of')} value={on} onChange={setOn} />
      {query.isError && <p role="alert" className="ui-danger ui-caption">{errorMessage(query.error, t('Could not explode the BOM.'))}</p>}
      {explosion && (
        <div role="region" aria-label={t('BOM explosion')} className="ui-grid ui-caption ui-follow--snug">
          <span>{explosionSummary(explosion)}{explosion.asOf ? ` · ${t('as of {day}', { day: explosion.asOf })}` : ''}</span>
          {explosion.problems.length > 0 && <p role="note" className="ui-warning ui-flush">{t('Not counted: {problems}', { problems: explosion.problems.join('; ') })}</p>}
          <table aria-label={t('Exploded materials')} data-width="full">
            <tbody>
              {explosion.lines.map((line, index) => (
                <tr key={`${line.parentItemId}-${line.itemId}-${index}`} className="ui-row">
                  <td className="ui-cell--snug" style={{ paddingLeft: 6 + (line.level - 1) * 16 }}>
                    {line.itemCode}{line.itemName ? ` · ${line.itemName}` : ''}
                    {line.bomId && <span className="inspector-hint"> · {t('own BOM v{version}', { version: line.bomVersion ?? '' })}</span>}
                  </td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text">{formatQty(line.quantity)} {line.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table aria-label={t('Bought materials')} data-width="full">
            <thead>
              <tr className="ui-row">
                <th className="ui-cell--snug">{t('Bought material')}</th><th className="ui-cell--snug ui-right ui-nowrap-text">{t('Total')}</th><th className="ui-cell--snug ui-right ui-nowrap-text">{t('Cost')}</th>
              </tr>
            </thead>
            <tbody>
              {explosion.materials.map((material) => (
                <tr key={material.itemId} className="ui-row">
                  <td className="ui-cell--snug">{material.itemCode}{material.itemName ? ` · ${material.itemName}` : ''}</td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text">{formatQty(material.quantity)} {material.unit}</td>
                  <td className="ui-cell--snug ui-right ui-nowrap-text" style={{ opacity: material.cost == null ? 0.5 : 1 }}>{material.cost == null ? t('no cost') : formatQty(material.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  )
}
