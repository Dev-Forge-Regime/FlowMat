import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useBomCostRollupQuery } from '../../../entities/bom/api/useBomCostRollup'
import { useUpdateItemMutation } from '../../../entities/catalog/api/useUpdateItemMutation'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { costGapPercent } from '../model/bomExplosionModel'
import { AsOfInput } from './AsOfInput'
import { t } from '../../../shared/i18n/t'

/**
 * Material cost per unit of every made item, rolled up through approved BOMs (docs/domain/multi-level-bom.md "반제품 원가
 * 누적"), beside the unit cost the item has now. "Use" writes a complete roll-up as the item's unit cost, which the
 * one-level BOM cost and stock value then pick up. Hidden when the project has no approved BOM.
 */
export function BomCostRollup({ projectId, onOpen }: { projectId: string; onOpen: (bomId: string) => void }) {
  const [on, setOn] = useState('')
  const rollupQuery = useBomCostRollupQuery(projectId, on)
  const updateItem = useUpdateItemMutation()
  const queryClient = useQueryClient()
  const lines = rollupQuery.data?.items ?? []
  if (rollupQuery.isError) {
    return <p className="ui-danger ui-caption">{errorMessage(rollupQuery.error, t('Failed to roll up costs.'))}</p>
  }
  // Hidden without approved BOMs today; kept once a day is chosen, so the day can be changed back.
  if (lines.length === 0 && !on) return null
  const differing = lines.filter((line) => line.complete && line.currentUnitCost !== Number(line.rolledUpCost)).length

  async function use(itemId: string, cost: number) {
    try {
      await updateItem.mutateAsync({ itemId, projectId, unitCost: cost })
      void queryClient.invalidateQueries({ queryKey: ['boms', projectId] })
    } catch {
      // Shown below.
    }
  }

  return (
    <details aria-label={t('Cost roll-up')} className="ui-section--divided ui-follow">
      <summary className="ui-click">
        <strong>{t('Cost roll-up')}</strong>{' '}
        <span className="inspector-hint">
          {t(lines.length === 1 ? 'material cost per unit of {count} made item' : 'material cost per unit of {count} made items', { count: lines.length })}
          {differing > 0 ? ` · ${t('{count} differ from their unit cost', { count: differing })}` : ''}
        </span>
      </summary>
      <p className="inspector-hint ui-mb6 ui-follow--snug">
        {t('Bought materials\' unit costs, through every approved BOM level. A sub-assembly counts at its own roll-up, not its stored unit cost. By-products earn no credit.')}
      </p>
      <AsOfInput label={t('Cost roll-up as of')} value={on} onChange={setOn} />
      {on && lines.length === 0 && rollupQuery.isSuccess && <p className="inspector-hint">{t('No approved BOM is effective on {day}.', { day: on })}</p>}
      <table data-width="full">
        <thead>
          <tr className="ui-thead-row">
            <th className="inv-cost-cell">{t('Item')}</th>
            <th className="inv-cost-cell ui-right ui-nowrap-text">{t('Levels')}</th>
            <th className="inv-cost-cell ui-right ui-nowrap-text">{t('Rolled-up cost')}</th>
            <th className="inv-cost-cell ui-right ui-nowrap-text">{t('Unit cost now')}</th>
            <th className="inv-cost-cell"><span className="sr-only">{t('Row actions')}</span></th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => {
            const gap = line.complete ? costGapPercent(Number(line.rolledUpCost), line.currentUnitCost) : null
            const same = line.currentUnitCost === Number(line.rolledUpCost)
            return (
              <tr key={line.itemId} className="ui-row">
                <td className="inv-cost-cell">
                  <button type="button" onClick={() => onOpen(line.bomId)} data-tone="link">
                    {line.itemCode}
                    {line.itemName ? ` · ${line.itemName}` : ''} <code>v{line.bomVersion}</code>
                  </button>
                  {!line.complete && (
                    <span className="ui-block ui-tiny ui-warning">
                      {line.missingCosts.length > 0 ? t('no unit cost: {items}', { items: line.missingCosts.join(', ') }) : ''}
                      {line.problems.length > 0 ? ` ${line.problems.join('; ')}` : ''}
                    </span>
                  )}
                </td>
                <td className="inv-cost-cell ui-right ui-nowrap-text">{line.levels}</td>
                <td className="inv-cost-cell ui-right ui-nowrap-text">
                  {line.complete ? '' : '≥ '}
                  {formatQty(line.rolledUpCost)} / {line.unit ?? t('unit')}
                </td>
                <td className="inv-cost-cell ui-right ui-nowrap-text">
                  {line.currentUnitCost == null ? '-' : formatQty(line.currentUnitCost)}
                  {gap != null && gap !== 0 && (
                    <span className="ui-block ui-tiny" style={{ color: Math.abs(gap) >= 10 ? 'var(--warning)' : undefined }}>
                      {gap > 0 ? '+' : ''}
                      {gap}%
                    </span>
                  )}
                </td>
                <td className="inv-cost-cell ui-cell--shrink">
                  {line.complete && !same && (
                    <button
                      type="button"
                      disabled={updateItem.isPending || Boolean(on)}
                      onClick={() => void use(line.itemId, Number(line.rolledUpCost))}
                      title={on ? t('Clear the day to set unit costs from today\'s roll-up') : t('Set the item\'s unit cost to the rolled-up cost')}
                      data-act="tiny"
                    >
                      {t('Use')}
                    </button>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {updateItem.isError && (
        <p className="ui-danger ui-caption ui-flush ui-follow--snug">{errorMessage(updateItem.error, t('The unit cost was not saved.'))}</p>
      )}
    </details>
  )
}
