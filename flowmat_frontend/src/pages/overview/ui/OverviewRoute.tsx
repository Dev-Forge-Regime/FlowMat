import { Link, useParams } from 'react-router-dom'
import { useInvoicesQuery, useReceivablesQuery } from '../../../entities/billing/api/useBilling'
import { usePayablesQuery, usePurchaseInvoicesQuery } from '../../../entities/billing/api/usePurchases'
import { useItemsQuery } from '../../../entities/catalog/api/useItemsQuery'
import { useInventoriesQuery } from '../../../entities/inventory/api/useInventoriesQuery'
import { useReorderListQuery } from '../../../entities/inventory/api/useStockAlerts'
import { useOpportunitiesQuery } from '../../../entities/crm/api/useCrm'
import { useWorkOrdersQuery } from '../../../entities/production/api/useWorkOrders'
import { editionAllows, useProjectEditionQuery } from '../../../entities/project/api/useProjectEdition'
import { useSalesOrdersQuery } from '../../../entities/sales/api/useSalesOrders'
import { t } from '../../../shared/i18n/t'
import { localToday } from '../../../shared/lib/localDate'
import { won } from '../../billing/model/billingModel'
import { lastMonths, monthlyTotals, openOrders, openPipeline, orderMargins, owedTotals, stockTotals, workOrderTotals } from '../model/overviewModel'
import { MonthlyChart } from './MonthlyChart'
import './overview.css'

function Tile({ label, value, sub, late }: { label: string; value: string; sub?: string; late?: boolean }) {
  return <div className="overview-tile">
    <dt>{label}</dt>
    <dd>{value}</dd>
    {sub && <dd className={late ? 'overview-sub overview-late' : 'overview-sub'}>{sub}</dd>}
  </div>
}

/**
 * What a manager looks at each day (docs/architecture/adr/ADR-062-overview.md): this month's sales and purchases, what is owed both
 * ways and how much is late, orders still to ship, open deals, stock at standard cost, work orders under way, and each order's
 * margin at standard cost.
 * Only the modules the project's edition turns on are shown and asked for.
 */
export function OverviewRoute() {
  const { projectId = '' } = useParams<{ projectId: string }>()
  const editionQuery = useProjectEditionQuery(projectId)
  const known = editionQuery.isSuccess || editionQuery.isError
  const erp = known && editionAllows(editionQuery.data, 'erp')
  const mes = known && editionAllows(editionQuery.data, 'mes')
  const today = localToday(new Date())
  const months = lastMonths(today, 6)
  const erpProject = erp ? projectId : ''
  const sales = useInvoicesQuery(erpProject).data ?? []
  const purchases = usePurchaseInvoicesQuery(erpProject).data ?? []
  const receivables = owedTotals(useReceivablesQuery(erpProject, today).data ?? [])
  const payables = owedTotals(usePayablesQuery(erpProject, today).data ?? [])
  const orders = useSalesOrdersQuery(erpProject).data ?? []
  const deals = openPipeline(useOpportunitiesQuery(erpProject).data ?? [])
  const stockProject = erp || mes ? projectId : ''
  const items = useItemsQuery(stockProject).data ?? []
  const stock = stockTotals(useInventoriesQuery(stockProject).data ?? [], items, useReorderListQuery(stockProject).data ?? [])
  const work = workOrderTotals(useWorkOrdersQuery(mes ? projectId : '').data ?? [], new Date())
  const totals = monthlyTotals(sales, purchases, months)
  const thisMonth = totals[totals.length - 1]
  const toShip = openOrders(orders)
  const margins = orderMargins(orders, items)

  return <div className="overview-route app-page">
    <Link to="/" style={{ fontSize: 13, color: 'var(--accent)' }}>{t('Back to home')}</Link>
    <h1>{t('Overview')}</h1>
    {!known && <p>{t('Loading...')}</p>}
    {known && !erp && !mes && <p className="inspector-hint">{t('This project has neither ERP nor MES turned on; its process flows are on the home screen.')}</p>}
    <section aria-label={t('Today at a glance')}><dl className="overview-tiles">
      {erp && <>
        <Tile label={t('Sales this month')} value={won(thisMonth?.sales ?? 0)} sub={t('supply amount, won')} />
        <Tile label={t('Purchases this month')} value={won(thisMonth?.purchases ?? 0)} sub={t('supply amount, won')} />
        <Tile label={t('Customers owe')} value={won(receivables.balance)} late={receivables.overdue > 0}
          sub={t('{amount} past due', { amount: won(receivables.overdue) })} />
        <Tile label={t('Owed to suppliers')} value={won(payables.balance)} late={payables.overdue > 0}
          sub={t('{amount} past due', { amount: won(payables.overdue) })} />
        <Tile label={t('Orders to ship')} value={String(toShip.count)} sub={t('{amount} left to ship', { amount: won(toShip.value) })} />
        <Tile label={t('Open deals')} value={String(deals.count)} sub={t('{amount} expected', { amount: won(deals.amount) })} />
      </>}
      {(erp || mes) && <Tile label={t('Stock at standard cost')} value={stock.value == null ? '—' : won(stock.value)} late={stock.below > 0}
        sub={stock.value == null ? t('{count} below safety stock · an item in stock has no cost', { count: stock.below })
          : t('{count} below safety stock', { count: stock.below })} />}
      {mes && <Tile label={t('Work orders open')} value={String(work.open)} late={work.late > 0}
        sub={t('{running} running · {late} late', { running: work.inProgress, late: work.late })} />}
    </dl></section>
    {erp && <MonthlyChart months={totals} />}
    {erp && <section aria-label={t('Order margins')} style={{ marginTop: 24 }}>
      <h2>{t('Order margins')}</h2>
      <p className="inspector-hint">{t('Confirmed orders less their quantities at each item\'s standard unit cost; an item with no cost leaves the margin blank.')}</p>
      {margins.length === 0 ? <p className="inspector-hint">{t('No confirmed orders yet.')}</p>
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
