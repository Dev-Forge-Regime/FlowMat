import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useInvoicePartnersQuery, useInvoiceTotalsQuery, useReceivablesQuery } from '../../../entities/billing/api/useBilling'
import { usePayablesQuery, usePurchaseInvoicePartnersQuery, usePurchaseInvoiceTotalsQuery } from '../../../entities/billing/api/usePurchases'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useInventoryTotalsQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { useReorderListQuery } from '../../../entities/inventory/api/useStockAlerts'
import { useOpportunityTotalsQuery } from '../../../entities/crm/api/useCrm'
import { useWorkOrderTotalsQuery } from '../../../entities/production/api/useWorkOrders'
import { editionAllows, useProjectEditionQuery } from '../../../entities/project/api/useProjectEdition'
import { useOrdersToShipQuery, useSalesOrderPagesQuery } from '../../../entities/sales/api/useSalesOrders'
import { t } from '../../../shared/i18n/t'
import { addressParams } from '../../../shared/lib/addressParams'
import { localToday } from '../../../shared/lib/localDate'
import { DateInput } from '../../../shared/ui/DateInput'
import { won } from '../../billing/model/billingModel'
import {
  dayOr, forPartner, lastMonths, monthEnd, monthRows, monthStart, orderMargins, owedTotals, partnerChoices,
} from '../model/overviewModel'
import { openDeals } from '../../crm/model/crmModel'
import { MonthlyChart } from './MonthlyChart'
import { TodayWork } from './TodayWork'
import './overview.css'

function Tile({ label, value, sub, late }: { label: string; value: string; sub?: string; late?: boolean }) {
  return <div className="overview-tile">
    <dt>{label}</dt>
    <dd>{value}</dd>
    {sub && <dd className={late ? 'overview-sub overview-late' : 'overview-sub'}>{sub}</dd>}
  </div>
}

/**
 * What a manager looks at each day (docs/architecture/adr/ADR-062-overview.md): what has to be done today (ADR-111), this month's sales and purchases, what is owed both
 * ways and how much is late, orders still to ship, open deals, stock at standard cost, work orders under way, and each order's
 * margin at standard cost.
 * Only the modules the project's edition turns on are shown and asked for.
 * A period (from, to) and one customer or supplier, kept in the address, narrow sales, purchases, what is owed both ways and the
 * chart (ROADMAP ERP-2); the partner is matched by its identifier. What is owed is as of the period's last day.
 */
export function OverviewRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const editionQuery = useProjectEditionQuery(projectId)
  const known = editionQuery.isSuccess || editionQuery.isError
  const erp = known && editionAllows(editionQuery.data, 'erp')
  const mes = known && editionAllows(editionQuery.data, 'mes')
  const today = localToday(new Date())
  const [search, setSearch] = useSearchParams()
  const from = dayOr(search.get('from'), monthStart(today))
  const to = dayOr(search.get('to'), today)
  const partnerId = search.get('partner') ?? ''
  const thisMonth = from === monthStart(today) && to === today
  const backwards = from > to
  const setFilter = (name: 'from' | 'to' | 'partner', value: string) => {
    const next = addressParams()
    if (value) next.set(name, value)
    else next.delete(name)
    setSearch(next, { replace: true })
  }
  const months = lastMonths(to, 6)
  const erpProject = erp ? projectId : ''
  // Added up over every document on the server; no list is read whole (docs/architecture/adr/ADR-103-list-paging.md).
  const salesPeriod = useInvoiceTotalsQuery(erpProject, from, to, partnerId)
  const purchasePeriod = usePurchaseInvoiceTotalsQuery(erpProject, from, to, partnerId)
  const chartFrom = `${months[0]}-01`
  const chartTo = monthEnd(months[months.length - 1])
  const salesByMonth = useInvoiceTotalsQuery(erpProject, chartFrom, chartTo, partnerId)
  const purchasesByMonth = usePurchaseInvoiceTotalsQuery(erpProject, chartFrom, chartTo, partnerId)
  const customers = useInvoicePartnersQuery(erpProject).data ?? []
  const suppliers = usePurchaseInvoicePartnersQuery(erpProject).data ?? []
  const receivableQuery = useReceivablesQuery(erpProject, to)
  const payableQuery = usePayablesQuery(erpProject, to)
  const receivableRows = receivableQuery.data ?? []
  const payableRows = payableQuery.data ?? []
  const partners = partnerChoices([...customers, ...receivableRows], [...suppliers, ...payableRows])
  const receivables = owedTotals(forPartner(receivableRows, partnerId))
  const payables = owedTotals(forPartner(payableRows, partnerId))
  // What could not be read is not shown as nothing: a tile whose reads failed says so instead of 0.
  const read = (value: string, ...queries: { isError: boolean }[]) => queries.some((one) => one.isError) ? '—' : value
  const supply = (query: typeof salesPeriod) => read(won(backwards ? 0 : query.data?.supplyAmount ?? 0), query)
  const newestQuery = useSalesOrderPagesQuery(erpProject, { status: 'confirmed' }, 10)
  const newestOrders = newestQuery.data?.pages[0]?.items ?? []
  const dealsQuery = useOpportunityTotalsQuery(erpProject)
  const deals = openDeals(dealsQuery.data ?? [])
  const stockProject = erp || mes ? projectId : ''
  const itemsQuery = useItemsQuery(stockProject)
  const items = itemsQuery.data ?? []
  const stockQuery = useInventoryTotalsQuery(stockProject)
  const reorderQuery = useReorderListQuery(stockProject)
  // Not a value when an item in stock has no cost, rather than one that leaves that stock out.
  const stockCosted = stockQuery.data?.uncosted === 0
  const below = (reorderQuery.data ?? []).filter((line) => line.shortageQuantity > 0).length
  const workQuery = useWorkOrderTotalsQuery(mes ? projectId : '')
  const work = workQuery.data ?? { open: 0, inProgress: 0, late: 0 }
  const totals = monthRows(months, salesByMonth.data, purchasesByMonth.data)
  const toShipQuery = useOrdersToShipQuery(erpProject)
  const toShip = toShipQuery.data ?? { count: 0, value: 0 }
  const margins = orderMargins(newestOrders, items)

  return <div className="overview-route app-page">
    <Link to="/" className="ui-back-link">{t('Back to home')}</Link>
    <h1>{t('Overview')}</h1>
    {!known && <p>{t('Loading...')}</p>}
    {known && !erp && !mes && <p className="inspector-hint">{t('This project has neither ERP nor MES turned on; its process flows are on the home screen.')}</p>}
    {erp && <TodayWork projectId={projectId} below={reorderQuery.isSuccess ? below : null} />}
    {erp && <form className="overview-filters" aria-label={t('Period and partner')} onSubmit={(event) => event.preventDefault()}>
      <label>{t('Period from')}<DateInput value={from} onChange={(day) => setFilter('from', day)} /></label>
      <label>{t('Period to')}<DateInput value={to} onChange={(day) => setFilter('to', day)} /></label>
      <label>{t('Customer or supplier')}<select value={partnerId} onChange={(event) => setFilter('partner', event.target.value)}>
        <option value="">{t('All partners')}</option>
        {partnerId && !partners.some((one) => one.partnerId === partnerId) && <option value={partnerId}>{t('A partner with no figures')}</option>}
        {partners.map((one) => <option key={one.partnerId} value={one.partnerId}>
          {one.customer && one.supplier ? t('{name} (customer and supplier)', { name: one.partnerName })
            : one.customer ? t('{name} (customer)', { name: one.partnerName }) : t('{name} (supplier)', { name: one.partnerName })}
        </option>)}
      </select></label>
      {(!thisMonth || partnerId) && <button type="button" onClick={() => setSearch(new URLSearchParams(), { replace: true })}>
        {t('This month, all partners')}</button>}
      {backwards && <p role="alert" className="overview-late">{t('The start of the period is after its end.')}</p>}
      <p className="inspector-hint">{t('The period and partner narrow sales, purchases, what is owed (as of the last day) and the chart; the other figures are for today.')}</p>
    </form>}
    <section aria-label={t('Today at a glance')}><dl className="overview-tiles">
      {erp && <>
        <Tile label={thisMonth ? t('Sales this month') : t('Sales in the period')} value={supply(salesPeriod)} sub={t('supply amount less credit notes, won')} />
        <Tile label={thisMonth ? t('Purchases this month') : t('Purchases in the period')} value={supply(purchasePeriod)}
          sub={t('supply amount less credit notes, won')} />
        <Tile label={t('Customers owe')} value={read(won(receivables.balance), receivableQuery)} late={receivables.overdue > 0}
          sub={t('{amount} past due', { amount: read(won(receivables.overdue), receivableQuery) })} />
        <Tile label={t('Owed to suppliers')} value={read(won(payables.balance), payableQuery)} late={payables.overdue > 0}
          sub={t('{amount} past due', { amount: read(won(payables.overdue), payableQuery) })} />
        <Tile label={t('Orders to ship')} value={read(String(toShip.count), toShipQuery)} sub={t('{amount} left to ship', { amount: read(won(toShip.value), toShipQuery) })} />
        <Tile label={t('Open deals')} value={read(String(deals.count), dealsQuery)} sub={t('{amount} expected', { amount: read(won(deals.amount), dealsQuery) })} />
      </>}
      {(erp || mes) && <Tile label={t('Stock at standard cost')} value={stockCosted ? read(won(Math.round(stockQuery.data!.value)), stockQuery) : '—'} late={below > 0}
        sub={stockQuery.isSuccess && !stockCosted ? t('{count} below safety stock · an item in stock has no cost', { count: read(String(below), reorderQuery) })
          : t('{count} below safety stock', { count: read(String(below), reorderQuery) })} />}
      {mes && <Tile label={t('Work orders open')} value={read(String(work.open), workQuery)} late={work.late > 0}
        sub={t('{running} running · {late} late', { running: read(String(work.inProgress), workQuery), late: read(String(work.late), workQuery) })} />}
    </dl></section>
    {erp && (salesByMonth.isError || purchasesByMonth.isError
      ? <p role="alert">{t('Could not load sales and purchases by month.')}</p> : <MonthlyChart months={totals} />)}
    {erp && <section aria-label={t('Order margins')} className="ui-mt24">
      <h2>{t('Order margins')}</h2>
      <p className="inspector-hint">{t('Confirmed orders less their quantities at each item\'s standard unit cost; an item with no cost leaves the margin blank.')}</p>
      {newestQuery.isError || itemsQuery.isError ? <p role="alert">{t('Could not load the order margins.')}</p>
        : newestQuery.isPending ? <p>{t('Loading...')}</p>
        : margins.length === 0 ? <p className="inspector-hint">{t('No confirmed orders yet.')}</p>
        : <table aria-label={t('Order margins')}>
          <thead><tr><th>{t('Order')}</th><th>{t('Customer')}</th><th className="overview-number">{t('Order value')}</th>
            <th className="overview-number">{t('Standard cost')}</th><th className="overview-number">{t('Margin')}</th></tr></thead>
          <tbody>{margins.map((one) => <tr key={one.salesOrderId}>
            <td>{one.orderNumber}</td><td>{one.partnerName ?? '—'}</td><td className="overview-number">{won(one.revenue)}</td>
            <td className="overview-number">{one.cost == null ? t('no cost') : won(one.cost)}</td>
            <td className="overview-number">{one.margin == null ? '—' : `${won(one.margin)} (${Math.round((one.rate ?? 0) * 100)}%)`}</td>
          </tr>)}</tbody>
        </table>}
    </section>}
  </div>
}
