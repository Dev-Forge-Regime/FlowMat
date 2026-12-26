import { useMemo, useState } from 'react'
import { useItemStockQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { useLotPages } from '../../../entities/inventory/api/useLots'
import {
  useDefectsQuery,
  useLogDefectMutation,
  useQualitySummaryQuery,
  useRecordInspectionMutation,
  useResolveDefectMutation,
} from '../../../entities/quality/api/useQuality'
import type { InspectionTarget } from '../../../entities/quality/model/qualityModel'
import { DefectForm, DefectList, InspectionForm } from '../../../entities/quality/ui/QualityRecords'
import { useInspectionStandardsQuery } from '../../../entities/quality/api/useInspectionStandards'
import { InspectionStandardsPanel } from './InspectionStandardsPanel'
import { NonconformityPanel } from './NonconformityPanel'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import type { ApiEnvelope, DefectDto, ItemDto, QualityInspectionDto } from '../../../shared/types/api'
import { defectsCsv, inspectionsCsv } from '../model/qualityExportModel'
import { QUALITY_PERIODS, formatRate, qualityTargets, windowStart } from '../model/qualityOverviewModel'
import { MoreRows, SearchBox, useSearchText } from '../../../shared/ui/PagedList'
import { nameOf, t } from '../../../shared/i18n/t'

/**
 * The project's quality at a glance (docs/domain/quality-inspection.md, summary): how many inspections passed, which
 * checks fail and which defects come up, over a chosen window. Open defects are listed below from any time, so they can
 * be resolved here; new inspections and defects are recorded on a run or a LOT.
 */
export function QualityPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const [days, setDays] = useState<number | null>(30)
  const from = windowStart(days)
  const summaryQuery = useQualitySummaryQuery(projectId, from)
  const openQuery = useDefectsQuery(projectId, {}, true)
  // Scrapping is offered from the stock of the defect being resolved, so only that item's is read.
  const [resolvingItemId, setResolvingItemId] = useState('')
  const resolvingStock = useItemStockQuery(projectId, resolvingItemId)
  const resolveMutation = useResolveDefectMutation(projectId)
  const standardsQuery = useInspectionStandardsQuery(projectId)

  const itemLabel = useMemo(() => {
    const labels = new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`]))
    return (itemId: string) => labels.get(itemId) ?? itemId
  }, [items])
  const summary = summaryQuery.data
  const open = openQuery.data ?? []
  const search = useSearchText()
  const lotPages = useLotPages(projectId, { status: 'open', q: search.text })
  const lots = useMemo(() => lotPages.data?.pages.flatMap((page) => page.items) ?? [], [lotPages.data])
  const recordMutation = useRecordInspectionMutation(projectId)
  const logMutation = useLogDefectMutation(projectId)
  const [form, setForm] = useState<null | 'inspection' | 'defect'>(null)
  // The LOTs come from the server as they are looked for; the items are all here, so the same text narrows them on the screen.
  const targets = useMemo(() => {
    const text = search.text.toLowerCase()
    return qualityTargets(items.filter((item) => `${item.itemCode}\n${item.itemName}`.toLowerCase().includes(text)), lots)
  }, [items, lots, search.text])
  const targetLabel = (target: InspectionTarget) =>
    target.lotId ? `LOT ${target.lotNo ?? target.lotId} · ${itemLabel(target.itemId)}` : itemLabel(target.itemId)
  const saveError = recordMutation.isError
    ? errorMessage(recordMutation.error, t('The inspection could not be saved.'))
    : logMutation.isError
      ? errorMessage(logMutation.error, t('The defect could not be saved.'))
      : null

  // What was searched for goes with the form it was typed in, however that closes.
  function showForm(next: typeof form) {
    search.clear()
    setForm(next)
  }

  function openForm(next: typeof form) {
    recordMutation.reset()
    logMutation.reset()
    showForm(next)
  }
  const nothingToInspect = lotPages.isPending || (targets.length === 0 && !search.text)
  // With no LOT in the project the items are everything there is to choose from.
  const finder = !(lotPages.isSuccess && lots.length === 0 && !search.input && !search.text) && <>
    <SearchBox label={t('Search LOTs and items')} placeholder={t('LOT number or item')} search={search} />
    {lotPages.isError && <p role="alert" className="ui-danger ui-flush">{errorMessage(lotPages.error, t('Could not load the LOTs.'))}</p>}
    {lotPages.isSuccess && targets.length === 0 && <span className="inspector-hint">{t('No LOT or item matches.')}</span>}
    <MoreRows query={lotPages} shown={lots.length} />
  </>
  const [exportError, setExportError] = useState<string | null>(null)

  /** Fetches the full list only when asked, and saves the period's part of it. */
  async function exportCsv(kind: 'inspections' | 'defects') {
    setExportError(null)
    try {
      const query = `projectId=${encodeURIComponent(projectId)}`
      const text =
        kind === 'inspections'
          ? inspectionsCsv(unwrapApiResponse(await httpClient.get<ApiEnvelope<QualityInspectionDto[]>>(`/quality-inspections?${query}`)), from)
          : defectsCsv(unwrapApiResponse(await httpClient.get<ApiEnvelope<DefectDto[]>>(`/defects?${query}&openOnly=false`)), from)
      const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `${kind}-${(from ?? 'all').slice(0, 10)}-to-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      setExportError(errorMessage(error, t('The export failed.')))
    }
  }

  return (
    <div className="ui-stack--wide">
      <div className="ui-toolbar-end">
        <label className="ui-field ui-caption">
          <span>{t('Period')}</span>
          <select value={days ?? ''} onChange={(e) => setDays(e.target.value === '' ? null : Number(e.target.value))}>
            {QUALITY_PERIODS.map((period) => (
              <option key={period.label} value={period.days ?? ''}>
                {period.label}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void exportCsv('inspections')}>{t('Inspections CSV')}</button>
        <button type="button" onClick={() => void exportCsv('defects')}>{t('Defects CSV')}</button>
        <span className="inspector-hint">{t('Inspections and defects are recorded on a run or a LOT.')}</span>
      </div>
      {exportError && <p role="alert" className="ui-danger ui-caption ui-flush">{exportError}</p>}

      <div className="ui-grid">
        {form === null && (
          <div className="ui-wrap-row ui-caption">
            <button type="button" disabled={nothingToInspect} onClick={() => openForm('inspection')}>
              {t('Record inspection')}
            </button>
            <button type="button" disabled={nothingToInspect} onClick={() => openForm('defect')}>
              {t('Log defect')}
            </button>
            <span className="inspector-hint">
              {t('For a LOT or an item without LOT tracking, such as goods received. Runs have their own on the run page.')}
            </span>
          </div>
        )}
        {form === 'inspection' && (
          <InspectionForm
            targets={targets}
            targetLabel={targetLabel}
            finder={finder}
            productionRunId={null}
            standards={standardsQuery.data ?? []}
            pending={recordMutation.isPending}
            onSubmit={(body) => recordMutation.mutateAsync(body)}
            onDone={() => showForm(null)}
            onCancel={() => openForm(null)}
          />
        )}
        {form === 'defect' && (
          <DefectForm
            targets={targets}
            targetLabel={targetLabel}
            finder={finder}
            productionRunId={null}
            fromInspection={null}
            pending={logMutation.isPending}
            onSubmit={async (body) => {
              await logMutation.mutateAsync(body)
              showForm(null)
            }}
            onCancel={() => openForm(null)}
          />
        )}
        {saveError && (
          <p role="alert" className="ui-danger ui-caption ui-flush">
            {saveError}
          </p>
        )}
      </div>

      {summaryQuery.isError && (
        <p className="ui-danger ui-caption">{errorMessage(summaryQuery.error, t('Failed to load the quality summary.'))}</p>
      )}
      {summary && (
        <>
          <dl aria-label={t('Quality summary')} className="ui-flex-split ui-flush ui-small">
            <Figure label={t('Inspections')} value={String(summary.inspections)} />
            <Figure label={t('Pass rate')} value={formatRate(summary.passRate)} />
            <Figure label={t('Failed')} value={String(summary.failed)} tone={summary.failed > 0 ? 'var(--danger)' : undefined} />
            <Figure label={t('Defects logged')} value={String(summary.openDefects + summary.resolvedDefects)} />
            <Figure label={t('Still open')} value={String(summary.openDefects)} tone={summary.openDefects > 0 ? 'var(--warning)' : undefined} />
          </dl>

          <div className="ui-flex-split">
            <section aria-label={t('Failures by check')} className="ui-flex-half">
              <h4 className="ui-mb4">{t('Failures by check')}</h4>
              {summary.failuresByCheck.length === 0 ? (
                <p className="inspector-hint">{t('No failed inspections in this period.')}</p>
              ) : (
                <table data-width="full">
                  <thead>
                    <tr>
                      <th className="ui-cell inv-col-rule">{t('Check')}</th>
                      <th className="ui-cell inv-col-rule ui-right">{t('Failed')}</th>
                      <th className="ui-cell inv-col-rule ui-right">{t('Of')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.failuresByCheck.map((check) => (
                      <tr key={check.inspectionType}>
                        <td className="ui-cell">{check.inspectionType}</td>
                        <td className="ui-cell ui-right">{check.failed}</td>
                        <td className="ui-cell ui-right">{check.inspections}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            <section aria-label={t('Defects by type')} className="ui-flex-half">
              <h4 className="ui-mb4">{t('Defects by type')}</h4>
              {summary.defectsByType.length === 0 ? (
                <p className="inspector-hint">{t('No defects logged in this period.')}</p>
              ) : (
                <table data-width="full">
                  <thead>
                    <tr>
                      <th className="ui-cell inv-col-rule">{t('Type')}</th>
                      <th className="ui-cell inv-col-rule ui-right">{t('Logged')}</th>
                      <th className="ui-cell inv-col-rule ui-right">{nameOf('qualityColumn', 'Open')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.defectsByType.map((type) => (
                      <tr key={type.defectType}>
                        <td className="ui-cell">{type.defectType}</td>
                        <td className="ui-cell ui-right">{type.count}</td>
                        <td className="ui-cell ui-right">{type.open}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>
          {(summary.byItem ?? []).length > 0 && (
            <section aria-label={t('Quality by item')}>
              <h4 className="ui-mb4">{t('By item')}</h4>
              <table aria-label={t('By item')} data-width="full">
                <thead>
                  <tr>
                    <th className="ui-cell inv-col-rule">{t('Item')}</th>
                    <th className="ui-cell inv-col-rule ui-right">{t('Failed checks')}</th>
                    <th className="ui-cell inv-col-rule ui-right">{t('Defects')}</th>
                    <th className="ui-cell inv-col-rule ui-right">{nameOf('qualityColumn', 'Open')}</th>
                    <th className="ui-cell inv-col-rule ui-right">{t('Defective qty')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(summary.byItem ?? []).map((line) => (
                    <tr key={line.itemId}>
                      <td className="ui-cell">{line.itemCode ? `${line.itemCode} · ${line.itemName ?? ''}` : line.itemId}</td>
                      <td className="ui-cell ui-right">
                        {line.failed} <span className="ui-meta--faint">{t('of {count}', { count: line.inspections })}</span>
                      </td>
                      <td className="ui-cell ui-right">{line.defects}</td>
                      <td className="ui-cell ui-right" style={{ color: line.openDefects > 0 ? 'var(--warning)' : undefined }}>{line.openDefects}</td>
                      <td className="ui-cell ui-right">
                        {line.defects > 0 ? `${formatQty(line.defectQuantity)} ${line.unit ?? ''}` : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      )}

      <section aria-label={t('Open defects')}>
        <h4 className="ui-mb4">{t('Open defects')}{open.length > 0 ? ` (${open.length})` : ''}</h4>
        {openQuery.isError && <p className="ui-danger ui-caption">{errorMessage(openQuery.error, t('Failed to load defects.'))}</p>}
        {open.length === 0 && !openQuery.isLoading && <p className="inspector-hint">{t('No open defects.')}</p>}
        <DefectList
          defects={open}
          subjectOf={(record) => {
            const item = record.itemId ? itemLabel(record.itemId) : (record.itemCode ?? '')
            return record.lotNo ? `${item} · LOT ${record.lotNo}` : item
          }}
          stock={resolvingStock.data ?? []}
          onResolving={(defect) => setResolvingItemId(defect.itemId ?? '')}
          resolving={resolveMutation.isPending}
          onResolve={(defect, resolution) => resolveMutation.mutateAsync({ defectLogId: defect.defectLogId, ...resolution })}
        />
        {resolvingItemId && resolvingStock.isError && (
          <p role="alert" className="ui-danger ui-caption">{errorMessage(resolvingStock.error, t('Could not load the stock.'))}</p>
        )}
        {resolveMutation.isError && (
          <p role="alert" className="ui-danger ui-caption">
            {errorMessage(resolveMutation.error, t('The defect could not be resolved.'))}
          </p>
        )}
      </section>

      <NonconformityPanel projectId={projectId} />
      <InspectionStandardsPanel projectId={projectId} items={items} />
    </div>
  )
}

function Figure({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="ui-figure">
      <dt>{label}</dt>
      <dd style={{ color: tone }}>{value}</dd>
    </div>
  )
}
