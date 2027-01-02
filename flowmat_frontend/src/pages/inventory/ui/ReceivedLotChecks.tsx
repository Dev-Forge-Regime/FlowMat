import { useInspectionStandardsQuery } from '../../../entities/quality/api/useInspectionStandards'
import { receiptChecklist } from '../../../entities/quality/model/standardModel'
import { QualitySection } from '../../../entities/quality/ui/QualitySection'
import { ReceiptChecklist } from '../../../entities/quality/ui/ReceiptChecklist'
import type { InventoryDto } from '../../../shared/types/api'
import { t } from '../../../shared/i18n/t'

/**
 * Right after stock comes in for a LOT, its receipt checks and the form to record them (docs/domain/inspection-standard.md),
 * so receiving and checking happen in one place; the same as under the LOT on the LOTs tab. Shows nothing when the
 * item has no receipt or any-stage checks.
 */
export function ReceivedLotChecks({
  projectId,
  lot,
  itemLabel,
  stock,
  onClose,
}: {
  projectId: string
  lot: { lotId: string; lotNo: string; itemId: string }
  itemLabel: (itemId: string) => string
  stock: InventoryDto[]
  onClose: () => void
}) {
  const standards = useInspectionStandardsQuery(projectId).data ?? []
  if (receiptChecklist(standards, lot.itemId, []).length === 0) return null
  return (
    <section aria-label={t('Receipt checks for LOT {lotNo}', { lotNo: lot.lotNo })}
      className="ui-section--divided">
      <div className="ui-title-row">
        <h3 className="ui-as-h4 ui-mb6">{t('Received LOT')} <code>{lot.lotNo}</code></h3>
        <button type="button" onClick={onClose} data-act="tiny">{t('Done')}</button>
      </div>
      <ReceiptChecklist projectId={projectId} lotId={lot.lotId} itemId={lot.itemId} />
      <QualitySection
        projectId={projectId}
        filter={{ lotId: lot.lotId }}
        targets={[{ key: `lot:${lot.lotId}`, itemId: lot.itemId, lotId: lot.lotId, direction: 'lot' }]}
        targetLabel={() => lot.lotNo}
        productionRunId={null}
        itemLabel={itemLabel}
        emptyHint=""
        stock={stock}
      />
    </section>
  )
}
