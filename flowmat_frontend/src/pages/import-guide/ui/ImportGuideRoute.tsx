import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useBomsQuery } from '../../../entities/bom/api/useBoms'
import { fetchLedgerPage } from '../../../entities/inventory/api/useLedgerSearch'
import { editionAllows, useProjectEditionQuery } from '../../../entities/project/api/useProjectEdition'
import { useProjectsQuery } from '../../../entities/project/api/useProjectsQuery'
import {
  IMPORT_GUIDE_PARAM,
  IMPORT_GUIDE_VALUE,
  currentImportStep,
  importGuideSteps,
  type ImportGuideStepKey,
} from '../../../features/import-guide/model/importGuide'
import { t } from '../../../shared/i18n/t'
import { stockImportTitle } from '../../inventory/model/stockImportModel'

const STEP_TEXT: Record<ImportGuideStepKey, { title: string; how: string; link: string }> = {
  items: {
    title: 'Items',
    how: 'Import the items you buy and make from an Excel or CSV file (item_code, item_name, unit, …) in the items spreadsheet.',
    link: 'Open the items spreadsheet',
  },
  bom: {
    title: 'BOM',
    how: 'Make a draft BOM for a product, add its materials from an Excel or CSV file (item_code, quantity, unit), then submit and approve it.',
    link: 'Open BOMs',
  },
  stock: {
    title: 'Stock',
    how: 'Receive the stock you have from an Excel or CSV file (item_code, location, quantity) with “{tab}” on the stock tab.',
    link: 'Open stock',
  },
}

/**
 * Starting with one's own data (ROADMAP next-work plan O-2): items, then an approved BOM, then stock. Each step leads to
 * the import screen that already exists and is done from what the project already has; this screen writes nothing.
 */
export function ImportGuideRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const project = (useProjectsQuery().data ?? []).find((entry) => entry.projectId === projectId)
  const edition = useProjectEditionQuery(projectId)
  const items = useItemsQuery(projectId)
  const boms = useBomsQuery(projectId)
  // One ledger line is enough: stock arrives only through the inventory command, which writes the ledger.
  const ledger = useQuery({
    queryKey: ['inventory-transactions', 'search', projectId, 'import-guide'],
    queryFn: () => fetchLedgerPage(projectId, {}, null, 1),
    enabled: Boolean(projectId),
  })
  const loading = items.isPending || boms.isPending || ledger.isPending
  const failed = items.isError || boms.isError || ledger.isError
  const steps = importGuideSteps({
    itemCount: (items.data ?? []).length,
    bomStatuses: (boms.data ?? []).map((bom) => bom.bomStatus),
    ledgerHasLine: (ledger.data?.items ?? []).length > 0,
  })
  const current = currentImportStep(steps)
  const done = steps.filter((step) => step.done).length
  const back = `${IMPORT_GUIDE_PARAM}=${IMPORT_GUIDE_VALUE}`

  return (
    <div className="app-page">
      <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
      <h1>{t('Bring in your data')}</h1>
      {project && <p>{project.projectName}</p>}
      <p>{t('Three steps, in order. Each one opens the import that is already there; come back here to see what is done.')}</p>
      {loading ? (
        <p role="status">{t('Loading...')}</p>
      ) : failed ? (
        <p role="alert">{t('What the project has could not be read. Reload to try again.')}</p>
      ) : (
        <>
          <p role="status" aria-label={t('Import progress')}>
            {current === null ? t('All three are done.') : t('{done} of {total} done', { done, total: steps.length })}
          </p>
          <ol aria-label={t('Import steps')} className="ui-numbered">
            {steps.map((step) => {
              const text = STEP_TEXT[step.key]
              const state = step.done ? t('Done') : step.key === current ? t('Now') : t('Later')
              const tab = step.tab === 'items' ? '' : `tab=${step.tab}&`
              return (
                <li key={step.key} aria-label={t(text.title)} aria-current={step.key === current ? 'step' : undefined}
                  style={{ marginBottom: 12 }}>
                  <strong>{t(text.title)}</strong> · <span data-testid="import-step-state">{state}</span>
                  <div className="ui-small">{t(text.how, { tab: stockImportTitle() })}</div>
                  <Link to={`/projects/${encodeURIComponent(projectId)}/inventory?${tab}${back}`}
                    className="ui-small ui-accent">{t(text.link)}</Link>
                </li>
              )
            })}
          </ol>
          {editionAllows(edition.data, 'erp') && <p>{t('Did customers still owe you, or did you owe suppliers, when you moved here?')}{' '}
            <Link to={`/projects/${encodeURIComponent(projectId)}/billing/opening-balances`} className="ui-accent">{t('Enter opening balances')}</Link></p>}
        </>
      )}
    </div>
  )
}
