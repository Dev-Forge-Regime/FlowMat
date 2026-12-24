import { useBomScrapPerformanceQuery } from '../../../entities/bom/api/useBoms'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { lossGap, percentLabel } from '../model/bomModel'
import { t } from '../../../shared/i18n/t'

const TONE_COLOR = { over: 'var(--warning)', under: 'var(--success)', even: undefined } as const

/**
 * Planned scrap against what the revision's finished runs lost, material by material (ADR-034): a guide to the scrap rate
 * of the next revision. Shown once some run has finished.
 */
export function BomScrapPerformance({ projectId, bomId, itemLabel }: {
  projectId: string
  bomId: string
  itemLabel: Map<string, string>
}) {
  const query = useBomScrapPerformanceQuery(projectId, bomId)
  if (query.isError) {
    return <p className="ui-danger ui-caption">{errorMessage(query.error, 'Could not work out the actual scrap.')}</p>
  }
  const data = query.data
  if (!data?.runs || !data.lines?.length) return null
  return (
    <div className="ui-subsection">
      <h4 className="ui-mb4 ui-small">{t('Scrap: planned vs actual')}</h4>
      <p className="inspector-hint ui-mb6 ui-caption">
        {t(data.runs === 1 ? 'Over {count} finished run of v{version}, against what their output takes without scrap.' : 'Over {count} finished runs of v{version}, against what their output takes without scrap.', { count: data.runs, version: data.bomVersion })}
      </p>
      <table aria-label={t('Scrap: planned vs actual')} data-width="full" data-size="caption">
        <thead>
          <tr className="ui-dim">
            <th className="ui-cell--snug ui-col-head">{t('Material')}</th>
            <th className="ui-cell--snug ui-col-head ui-right">{t('Planned')}</th>
            <th className="ui-cell--snug ui-col-head ui-right">{t('Actual')}</th>
            <th className="ui-cell--snug ui-col-head ui-right">{t('Used')}</th>
          </tr>
        </thead>
        <tbody>
          {data.lines.map((line) => {
            const gap = lossGap(line.plannedScrapRate, line.actualLossRate)
            return (
              <tr key={line.itemId} className="ui-row">
                <td className="ui-cell--snug">
                  {itemLabel.get(line.itemId) ?? line.itemCode}
                  {!line.complete && <span className="inspector-hint"> {t('· some inputs could not be counted')}</span>}
                </td>
                <td className="ui-cell--snug ui-right">{percentLabel(line.plannedScrapRate)}</td>
                <td style={{ color: gap ? TONE_COLOR[gap.tone] : undefined }} className="ui-cell--snug ui-right">
                  {line.actualLossRate == null ? '-' : percentLabel(line.actualLossRate)}
                  {gap && gap.tone !== 'even' && ` ${t('({points}{points2} pts)', { points: gap.points > 0 ? '+' : '', points2: gap.points })}`}
                </td>
                <td className="ui-cell--snug ui-right ui-nowrap-text">
                  {t('{actual} of {net}', { actual: formatQty(line.actual), net: `${formatQty(line.net)} ${line.unit ?? ''}` })} · {t(line.runs === 1 ? '{count} run' : '{count} runs', { count: line.runs })}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
