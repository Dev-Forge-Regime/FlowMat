import { editionAllows, type EditionModule, type ProjectEditionDto } from '../../entities/project/api/useProjectEdition'
import {
  preloadBillingRoute,
  preloadCashForecastRoute,
  preloadTradeStatusRoute,
  preloadExpensesRoute,
  preloadCrmRoute,
  preloadInventoryRoute,
  preloadOverviewRoute,
  preloadPartnersRoute,
  preloadPayablesRoute,
  preloadReceivablesRoute,
  preloadRulesRoute,
  preloadRunsRoute,
  preloadSalesRoute,
  preloadSequenceRoute,
  preloadTemplatesRoute,
} from '../router/routePreload'

export interface NavItem {
  label: string
  to: string
  /** The product module the screen belongs to; hidden when the project has it off (ADR-059). */
  module?: EditionModule
  /** Only this address is "here", not the screens under it. */
  end?: boolean
  preload?: () => Promise<unknown>
}

export interface NavGroup {
  /** No label for the first group. */
  label: string | null
  items: NavItem[]
}

/**
 * The main menu, grouped by what the person is doing (docs/design/ui-direction.md). The labels are the English keys of
 * the translation table. A project's module screens wait until its edition is known, so a menu that is then left out
 * never shows.
 */
export function navGroups(projectId: string, edition: ProjectEditionDto | undefined, editionKnown: boolean): NavGroup[] {
  const home: NavItem = { label: 'Start page', to: '/', end: true }
  const organizations: NavItem = { label: 'Organizations', to: '/organizations' }
  if (!projectId) return [{ label: null, items: [home, organizations] }]
  const at = (path: string) => `/projects/${projectId}/${path}`
  const groups: NavGroup[] = [
    { label: null, items: [home, { label: 'Overview', to: at('overview'), preload: preloadOverviewRoute },
      { label: 'Sales and purchases', module: 'erp', to: at('billing/status'), preload: preloadTradeStatusRoute }] },
    {
      label: 'Selling',
      items: [
        { label: 'Deals', module: 'erp', to: at('crm'), preload: preloadCrmRoute },
        { label: 'Sales', module: 'erp', to: at('sales'), preload: preloadSalesRoute },
        { label: 'Invoices', module: 'erp', to: at('billing'), end: true, preload: preloadBillingRoute },
        { label: 'Receivables', module: 'erp', to: at('billing/receivables'), preload: preloadReceivablesRoute },
      ],
    },
    {
      label: 'Buying and stock',
      items: [
        { label: 'Inventory', to: at('inventory'), preload: preloadInventoryRoute },
        { label: 'Partners', module: 'erp', to: at('partners'), preload: preloadPartnersRoute },
        { label: 'Payables', module: 'erp', to: at('billing/payables'), preload: preloadPayablesRoute },
        { label: 'Expenses and cash book', module: 'erp', to: at('billing/expenses'), preload: preloadExpensesRoute },
        { label: 'Cash forecast', module: 'erp', to: at('billing/cash'), preload: preloadCashForecastRoute },
      ],
    },
    {
      label: 'Production',
      items: [
        { label: 'Runs', module: 'flow', to: at('runs'), preload: preloadRunsRoute },
        { label: 'Work order sequence', module: 'mes', to: at('sequence'), preload: preloadSequenceRoute },
        { label: 'Templates', module: 'flow', to: at('templates'), preload: preloadTemplatesRoute },
        { label: 'Rules', module: 'flow', to: at('rules'), preload: preloadRulesRoute },
      ],
    },
    {
      label: 'Project',
      items: [{ label: 'Bring in your data', to: at('start') }, { label: 'Settings', to: at('settings') }, organizations],
    },
  ]
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.module || (editionKnown && editionAllows(edition, item.module))),
    }))
    .filter((group) => group.items.length > 0)
}

/**
 * Where choosing another project leads: the same screen of that project, without the ids that belong to the old one.
 * A workflow editor has no counterpart in another project, so it leads home. Null means stay where you are.
 */
export function pathInProject(pathname: string, projectId: string): string | null {
  const match = /^\/projects\/[^/]+\/([^/]+)(?:\/([^/]+))?/.exec(pathname)
  if (!match) return null
  const [, section, next] = match
  if (section === 'workflows') return '/'
  const money = section === 'billing' && (next === 'receivables' || next === 'payables') ? `/${next}` : ''
  return `/projects/${projectId}/${section}${money}`
}
