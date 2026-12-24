import { RunByProductValuePanel } from './RunByProductValuePanel'
import { RunWasteDisposalPanel } from './RunWasteDisposalPanel'
import { useRunCostQuery, useRunMaterialUsageQuery } from '../../../entities/production/api/useRunCost'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { RunMaterialUsageDto } from '../../../shared/types/api'
import { basisLabel, formatVariance, varianceTone, yieldLabel, type VarianceTone } from '../model/usageModel'
import { formatQty } from './runDisplay'
import { costBasisLabel } from '../model/costBasisModel'
import { t } from '../../../shared/i18n/t'

const TONE_COLORS: Record<VarianceTone, string | undefined> = { over: 'var(--warning)', under: '#0369a1', even: undefined, unknown: undefined }

/**
 * What the run's inputs cost at current or original finish-time unit costs, and per unit made (docs/domain/material-cost.md). Items without a
 * unit cost are shown as such and keep the total marked incomplete. A run started from a BOM also shows its use against
 * the BOM, scaled to the output.
 */
export function RunCostPanel({ runId }: { runId: string }) {
  const costQuery = useRunCostQuery(runId)
  const usageQuery = useRunMaterialUsageQuery(runId)
  const cost = costQuery.data
  const usage = usageQuery.data

  return (
    <section aria-label={t('Material cost')} className="ui-panel">
      <h3>{t('Material cost')}</h3>
      {cost && <p aria-label={t('Price basis')} className="inspector-hint">{costBasisLabel(cost)}</p>}
      {cost?.madeLotCosts === 'APPLIED' && (
        <p className="inspector-hint">{t('LOTs other runs made cost what those runs did, labor and machine time included.')}</p>
      )}
      {cost?.madeLotCosts === 'OWNER_ONLY' && (
        <p className="inspector-hint">{t('LOTs other runs made are shown at item prices; only the project owner sees what they cost to make.')}</p>
      )}
      {costQuery.isError && <p className="ui-danger ui-caption">{errorMessage(costQuery.error, t('Could not work out the cost.'))}</p>}
      {cost && cost.lines.length === 0 && <p className="inspector-hint">{t('No inputs recorded yet.')}</p>}
      {cost && cost.lines.length > 0 && (
        <table aria-label={t('Material cost lines')} data-width="full" data-size="caption">
          <tbody>
            {cost.lines.map((line) => (
              <tr key={line.itemId} className="ui-row">
                <td className="ui-cell--snug">
                  {line.itemCode}
                  {line.itemName ? ` · ${line.itemName}` : ''}
                  {line.costBasis === 'ESTIMATED' && <span className="ui-aside">· {t('estimated price')}</span>}
                  {line.costSource === 'MADE_RUN' && <span className="ui-aside">· {t('cost of the run that made it')}</span>}
                  {line.costSource === 'MIXED' && <span className="ui-aside">· {t('item price and making cost')}</span>}
                </td>
                <td className="ui-cell--snug ui-right">{line.quantity == null ? '-' : `${formatQty(line.quantity)} ${line.unit ?? ''}`}</td>
                <td className="ui-cell--snug ui-right" style={{ opacity: line.cost == null ? 0.5 : 1 }}>{line.cost == null ? t('no cost') : formatQty(line.cost)}</td>
              </tr>
            ))}
            <tr>
              <td className="ui-cell--snug"><strong>{t('Total')}</strong></td>
              <td className="ui-cell--snug" />
              <td className="ui-cell--snug ui-right"><strong>{formatQty(cost.materialCost)}</strong></td>
            </tr>
          </tbody>
        </table>
      )}
      {cost && cost.lines.length > 0 && (
        <p className="ui-feedback">
          {!cost.costComplete
            ? t('Some inputs have no known cost or compatible unit; the total leaves them out and there is no cost per unit.')
            : cost.costPerUnit != null
              ? t('Per unit made: {costPerUnit} ({outputQuantity} made)', { costPerUnit: formatQty(cost.costPerUnit), outputQuantity: formatQty(cost.outputQuantity ?? 0) })
              : t('Cost per unit appears once the run has an output quantity.')}
        </p>
      )}
      {usage?.bomId && usage.lines.length > 0 && <UsageAgainstBom usage={usage} />}
      <RunByProductValuePanel runId={runId} />
      <RunWasteDisposalPanel runId={runId} />
    </section>
  )
}

function UsageAgainstBom({ usage }: { usage: RunMaterialUsageDto }) {
  return (
    <div aria-label={t('Use against BOM')} className="ui-part ui-part--close">
      <h4 className="ui-mb4">{t('Use against BOM')}{usage.bomVersion != null ? ` v${usage.bomVersion}` : ''}</h4>
      <p className="inspector-hint ui-mb6">
        {basisLabel(usage, formatQty)} {yieldLabel(usage, formatQty)}
      </p>
      <table data-width="full" data-size="caption">
        <thead>
          <tr className="ui-dim">
            <th className="ui-cell--snug ui-left ui-col-head">{t('Item')}</th>
            <th className="ui-cell--snug ui-right ui-col-head">{t('Standard')}</th>
            <th className="ui-cell--snug ui-right ui-col-head">{t('Used')}</th>
            <th className="ui-cell--snug ui-right ui-col-head">{t('Difference')}</th>
          </tr>
        </thead>
        <tbody>
          {usage.lines.map((line) => (
            <tr key={line.itemId} className="ui-row">
              <td className="ui-cell--snug ui-cell--wrap">
                {line.itemCode}
                {!line.inBom && (
                  <span className="ui-aside ui-aside--note">{line.optional ? t('optional, not picked') : t('not in BOM')}</span>
                )}
                {line.substituteFor && (
                  <span className="ui-aside ui-aside--note">
                    {t('substitute for {item}', { item: usage.lines.find((other) => other.itemId === line.substituteFor)?.itemCode ?? t('a BOM material') })}
                  </span>
                )}
              </td>
              <td className="ui-cell--snug ui-right ui-nowrap-text">{line.standard == null ? '-' : `${formatQty(line.standard)} ${line.unit ?? ''}`}</td>
              <td className="ui-cell--snug ui-right ui-nowrap-text">{line.actual == null ? '-' : `${formatQty(line.actual)} ${line.unit ?? ''}`}</td>
              <td className="ui-cell--snug ui-right" style={{ color: TONE_COLORS[varianceTone(line)] }}>{formatVariance(line, formatQty)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ui-feedback">
        {usage.varianceCost === 0 && usage.varianceCostComplete
          ? t('Used as the BOM allows.')
          : t('Difference at unit cost: {value}', { value: `${usage.varianceCost > 0 ? '+' : ''}${formatQty(usage.varianceCost)}` })
            + (usage.varianceCostComplete ? '' : ` ${t('(items without a unit cost left out)')}`)}
      </p>
    </div>
  )
}
