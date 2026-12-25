import { useMemo } from 'react'
import { useStockOfItems } from '../../../entities/inventory/api/useInventoriesQuery'
import { useLotsOfItems } from '../../../entities/inventory/api/useLots'
import { inspectionTargets, type InspectionTarget } from '../../../entities/quality/model/qualityModel'
import { QualitySection } from '../../../entities/quality/ui/QualitySection'
import { RunQualityChecklist } from './RunQualityChecklist'
import type { ProductionRunDto, ProductionRunItemDto } from '../../../shared/types/api'
import { t } from '../../../shared/i18n/t'

interface Props {
  projectId: string
  run: ProductionRunDto
  runItems: ProductionRunItemDto[]
  itemLabel: (itemId: string) => string
}

/** Inspections and defects of what this run used and made (docs/domain/quality-inspection.md). */
export function RunQualityPanel({ projectId, run, runItems, itemLabel }: Props) {
  const itemIds = runItems.map((item) => item.itemId)
  const lots = useLotsOfItems(projectId, itemIds)
  const stock = useStockOfItems(projectId, itemIds)
  const lotNo = useMemo(() => new Map(lots.map((lot) => [lot.lotId, lot.lotNo])), [lots])
  const targets = useMemo(() => inspectionTargets(runItems), [runItems])
  const filter = useMemo(() => ({ productionRunId: run.productionRunId }), [run.productionRunId])

  function targetLabel(target: InspectionTarget) {
    return `${target.direction} · ${itemLabel(target.itemId)}${target.lotId ? ` · LOT ${lotNo.get(target.lotId) ?? target.lotId}` : ''}`
  }

  return (
    <section aria-label={t('Quality')} className="ui-panel">
      <h3>{t('Quality')}</h3>
      <RunQualityChecklist projectId={projectId} productionRunId={run.productionRunId} />
      <QualitySection
        projectId={projectId}
        filter={filter}
        targets={targets}
        targetLabel={targetLabel}
        productionRunId={run.productionRunId}
        itemLabel={itemLabel}
        emptyHint={t('Record items first; they are what gets inspected.')}
        stock={stock}
        intro={
          <p className="inspector-hint ui-mt0">
            {t('Inspections are kept as recorded; a new one follows a wrong one. Releasing a quarantined LOT is done from Stock.')}
          </p>
        }
      />
    </section>
  )
}
