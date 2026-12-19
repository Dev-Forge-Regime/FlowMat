import { useState } from 'react'
import { useBomExplosionQuery } from '../../../entities/bom/api/useBomExplosion'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { explosionSummary } from '../model/bomExplosionModel'
import { AsOfInput } from './AsOfInput'

const cell = { padding: '4px 6px' } as const
const num = { ...cell, textAlign: 'right', whiteSpace: 'nowrap' } as const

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
      <summary className="ui-click ui-small">Through sub-assemblies (all levels)</summary>
      <AsOfInput label="Explosion as of" value={on} onChange={setOn} />
      {query.isError && <p role="alert" className="ui-danger ui-caption">{errorMessage(query.error, 'Could not explode the BOM.')}</p>}
      {explosion && (
        <div role="region" aria-label="BOM explosion" className="ui-grid ui-caption ui-follow--snug">
          <span>{explosionSummary(explosion)}{explosion.asOf ? ` · as of ${explosion.asOf}` : ''}</span>
          {explosion.problems.length > 0 && <p role="note" className="ui-warning ui-flush">Not counted: {explosion.problems.join('; ')}</p>}
          <table aria-label="Exploded materials" data-width="full">
            <tbody>
              {explosion.lines.map((line, index) => (
                <tr key={`${line.parentItemId}-${line.itemId}-${index}`} className="ui-row">
                  <td style={{ ...cell, paddingLeft: 6 + (line.level - 1) * 16 }}>
                    {line.itemCode}{line.itemName ? ` · ${line.itemName}` : ''}
                    {line.bomId && <span className="inspector-hint"> · own BOM v{line.bomVersion}</span>}
                  </td>
                  <td style={num}>{formatQty(line.quantity)} {line.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <table aria-label="Bought materials" data-width="full">
            <thead>
              <tr className="ui-row">
                <th style={cell}>Bought material</th><th style={num}>Total</th><th style={num}>Cost</th>
              </tr>
            </thead>
            <tbody>
              {explosion.materials.map((material) => (
                <tr key={material.itemId} className="ui-row">
                  <td style={cell}>{material.itemCode}{material.itemName ? ` · ${material.itemName}` : ''}</td>
                  <td style={num}>{formatQty(material.quantity)} {material.unit}</td>
                  <td style={{ ...num, opacity: material.cost == null ? 0.5 : 1 }}>{material.cost == null ? 'no cost' : formatQty(material.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  )
}
