import { Suspense, lazy } from 'react'
import { Navigate, createBrowserRouter } from 'react-router-dom'
import {
  preloadInventoryRoute,
  preloadPartnersRoute,
  preloadRulesRoute,
  preloadSequenceRoute,
  preloadRunDetailRoute,
  preloadRunsRoute,
  preloadSalesRoute,
  preloadBillingRoute,
  preloadInvoicePrintRoute,
  preloadCreditNotePrintRoute,
  preloadMonthEndRoute,
  preloadOpeningBalancesRoute,
  preloadPartnerLedgerRoute,
  preloadStatementsRoute,
  preloadReceivablesRoute,
  preloadCashForecastRoute,
  preloadTradeStatusRoute,
  preloadExpensesRoute,
  preloadCollectionsRoute,
  preloadReminderPrintRoute,
  preloadPayablesRoute,
  preloadCrmRoute,
  preloadOverviewRoute,
  preloadShipmentNoteRoute,
  preloadPurchaseOrderPrintRoute,
  preloadQuotePrintRoute,
  preloadTemplatesRoute,
} from './routePreload'
import { preloadWorkspaceRoute } from '../../pages/workspace/ui/workspacePreload'
import { AuthGuard } from './AuthGuard'
import { AdminGuard } from './AdminGuard'
import { AppShell } from '../shell/AppShell'
import { RouteError } from './RouteError'

const HomeRoute = lazy(() =>
  import('../../pages/home/ui/HomeRoute').then((m) => ({ default: m.HomeRoute }))
)
const InviteAcceptRoute = lazy(() =>
  import('../../pages/invite/ui/InviteAcceptRoute').then((m) => ({ default: m.InviteAcceptRoute }))
)
const OAuthCallbackRoute = lazy(() =>
  import('../../pages/oauth/ui/OAuthCallbackRoute').then((m) => ({ default: m.OAuthCallbackRoute }))
)
const DormantReactivationRoute = lazy(() =>
  import('../../pages/dormant/ui/DormantReactivationRoute').then((m) => ({ default: m.DormantReactivationRoute }))
)
const PasswordChangeRoute = lazy(() =>
  import('../../pages/account/ui/PasswordChangeRoute').then((m) => ({ default: m.PasswordChangeRoute }))
)
const AdminRoute = lazy(() =>
  import('../../pages/admin/ui/AdminRoute').then((m) => ({ default: m.AdminRoute }))
)
const EditorDemoRoute = lazy(() =>
  import('../../pages/editor-demo/ui/EditorDemoRoute').then((m) => ({ default: m.EditorDemoRoute }))
)
const OrganizationsRoute = lazy(() =>
  import('../../pages/organizations/ui/OrganizationsRoute').then((m) => ({ default: m.OrganizationsRoute }))
)
const ProjectSettingsRoute = lazy(() =>
  import('../../pages/project-settings/ui/ProjectSettingsRoute').then((m) => ({ default: m.ProjectSettingsRoute }))
)
const WorkspaceRoute = lazy(() =>
  preloadWorkspaceRoute().then((m) => ({ default: m.WorkspaceRoute }))
)
const DrawingRoute = lazy(() =>
  import('../../pages/drawing/ui/DrawingRoute').then((m) => ({ default: m.DrawingRoute }))
)
const InventoryRoute = lazy(() =>
  preloadInventoryRoute().then((m) => ({ default: m.InventoryRoute }))
)
const PartnersRoute = lazy(() =>
  preloadPartnersRoute().then((m) => ({ default: m.PartnersRoute }))
)
const SalesOrdersRoute = lazy(() =>
  preloadSalesRoute().then((m) => ({ default: m.SalesOrdersRoute }))
)
const ShipmentNoteRoute = lazy(() =>
  preloadShipmentNoteRoute().then((m) => ({ default: m.ShipmentNoteRoute }))
)
const PurchaseOrderPrintRoute = lazy(() =>
  preloadPurchaseOrderPrintRoute().then((m) => ({ default: m.PurchaseOrderPrintRoute }))
)
const QuotePrintRoute = lazy(() =>
  preloadQuotePrintRoute().then((m) => ({ default: m.QuotePrintRoute }))
)
const BillingRoute = lazy(() =>
  preloadBillingRoute().then((m) => ({ default: m.BillingRoute }))
)
const InvoicePrintRoute = lazy(() =>
  preloadInvoicePrintRoute().then((m) => ({ default: m.InvoicePrintRoute }))
)
const CreditNotePrintRoute = lazy(() =>
  preloadCreditNotePrintRoute().then((m) => ({ default: m.CreditNotePrintRoute }))
)
const MonthEndRoute = lazy(() =>
  preloadMonthEndRoute().then((m) => ({ default: m.MonthEndRoute }))
)
const OpeningBalancesRoute = lazy(() =>
  preloadOpeningBalancesRoute().then((m) => ({ default: m.OpeningBalancesRoute }))
)
const StatementsRoute = lazy(() =>
  preloadStatementsRoute().then((m) => ({ default: m.StatementsRoute }))
)
const PartnerLedgerRoute = lazy(() =>
  preloadPartnerLedgerRoute().then((m) => ({ default: m.PartnerLedgerRoute }))
)
const ReceivablesRoute = lazy(() =>
  preloadReceivablesRoute().then((m) => ({ default: m.ReceivablesRoute }))
)
const PayablesRoute = lazy(() =>
  preloadPayablesRoute().then((m) => ({ default: m.PayablesRoute }))
)
const CashForecastRoute = lazy(() =>
  preloadCashForecastRoute().then((m) => ({ default: m.CashForecastRoute }))
)
const TradeStatusRoute = lazy(() =>
  preloadTradeStatusRoute().then((m) => ({ default: m.TradeStatusRoute }))
)
const ExpensesRoute = lazy(() =>
  preloadExpensesRoute().then((m) => ({ default: m.ExpensesRoute }))
)
const CollectionsRoute = lazy(() =>
  preloadCollectionsRoute().then((m) => ({ default: m.CollectionsRoute }))
)
const ReminderPrintRoute = lazy(() =>
  preloadReminderPrintRoute().then((m) => ({ default: m.ReminderPrintRoute }))
)
const CrmRoute = lazy(() =>
  preloadCrmRoute().then((m) => ({ default: m.CrmRoute }))
)
const OverviewRoute = lazy(() =>
  preloadOverviewRoute().then((m) => ({ default: m.OverviewRoute }))
)
const RunsRoute = lazy(() =>
  preloadRunsRoute().then((m) => ({ default: m.RunsRoute }))
)
const RunDetailRoute = lazy(() =>
  preloadRunDetailRoute().then((m) => ({ default: m.RunDetailRoute }))
)
const TemplatesRoute = lazy(() =>
  preloadTemplatesRoute().then((m) => ({ default: m.TemplatesRoute }))
)
const ImportGuideRoute = lazy(() =>
  import('../../pages/import-guide/ui/ImportGuideRoute').then((m) => ({ default: m.ImportGuideRoute }))
)
const SequenceRoute = lazy(() =>
  preloadSequenceRoute().then((m) => ({ default: m.SequenceRoute }))
)
const RulesRoute = lazy(() =>
  preloadRulesRoute().then((m) => ({ default: m.RulesRoute }))
)

function RouteFallback() {
  return <div className="workspace-loading">Loading...</div>
}

function withSuspense(element: React.ReactNode) {
  return <Suspense fallback={<RouteFallback />}>{element}</Suspense>
}

export const router = createBrowserRouter([{ errorElement: <RouteError />, children: [
  // Public routes
  { path: '/', element: withSuspense(<HomeRoute />) },
  { path: '/invite/accept', element: withSuspense(<InviteAcceptRoute />) },
  { path: '/oauth2/success', element: withSuspense(<OAuthCallbackRoute />) },
  { path: '/reactivate-account', element: withSuspense(<DormantReactivationRoute />) },
  { path: '/editor-demo', element: withSuspense(<EditorDemoRoute />) },

  // Protected routes — AuthGuard redirects to / if no token
  {
    element: <AuthGuard />,
    children: [
      // Printed pages stand alone, without the menu.
      { path: '/projects/:projectId/billing/invoices/:invoiceId', element: withSuspense(<InvoicePrintRoute />) },
      { path: '/projects/:projectId/billing/invoices/:invoiceId/credit-notes/:creditNoteId', element: withSuspense(<CreditNotePrintRoute />) },
      { path: '/projects/:projectId/billing/collections/:partnerId/reminder', element: withSuspense(<ReminderPrintRoute />) },
      { path: '/projects/:projectId/billing/ledger', element: withSuspense(<PartnerLedgerRoute />) },
      { path: '/projects/:projectId/billing/statements', element: withSuspense(<StatementsRoute />) },
      { path: '/projects/:projectId/sales/shipments/:shipmentId', element: withSuspense(<ShipmentNoteRoute />) },
      { path: '/projects/:projectId/purchase-orders/:purchaseOrderId/print', element: withSuspense(<PurchaseOrderPrintRoute />) },
      { path: '/projects/:projectId/sales/orders/:salesOrderId/quote', element: withSuspense(<QuotePrintRoute />) },
      {
        element: <AppShell />,
        children: [
          {
            errorElement: <RouteError />,
            children: [
              {
                element: <AdminGuard />,
                children: [
                  { path: '/admin', element: withSuspense(<AdminRoute />) },
                ],
              },
              { path: '/account/password', element: withSuspense(<PasswordChangeRoute />) },
              { path: '/organizations', element: withSuspense(<OrganizationsRoute />) },
              { path: '/organizations/:organizationId', element: withSuspense(<OrganizationsRoute />) },
              { path: '/projects/:projectId/settings', element: withSuspense(<ProjectSettingsRoute />) },
              { path: '/projects/:projectId/workflows/:workflowId', element: withSuspense(<WorkspaceRoute />) },
              { path: '/projects/:projectId/workflows/:workflowId/drawing', element: withSuspense(<DrawingRoute />) },
              { path: '/projects/:projectId/inventory', element: withSuspense(<InventoryRoute />) },
              { path: '/projects/:projectId/start', element: withSuspense(<ImportGuideRoute />) },
              { path: '/projects/:projectId/partners', element: withSuspense(<PartnersRoute />) },
              { path: '/projects/:projectId/sales', element: withSuspense(<SalesOrdersRoute />) },
              { path: '/projects/:projectId/billing', element: withSuspense(<BillingRoute />) },
              { path: '/projects/:projectId/billing/receivables', element: withSuspense(<ReceivablesRoute />) },
              { path: '/projects/:projectId/billing/payables', element: withSuspense(<PayablesRoute />) },
              { path: '/projects/:projectId/billing/collections', element: withSuspense(<CollectionsRoute />) },
              { path: '/projects/:projectId/billing/month-end', element: withSuspense(<MonthEndRoute />) },
              { path: '/projects/:projectId/billing/opening-balances', element: withSuspense(<OpeningBalancesRoute />) },
              { path: '/projects/:projectId/billing/status', element: withSuspense(<TradeStatusRoute />) },
              { path: '/projects/:projectId/billing/expenses', element: withSuspense(<ExpensesRoute />) },
              { path: '/projects/:projectId/billing/cash', element: withSuspense(<CashForecastRoute />) },
              { path: '/projects/:projectId/crm', element: withSuspense(<CrmRoute />) },
              { path: '/projects/:projectId/overview', element: withSuspense(<OverviewRoute />) },
              { path: '/projects/:projectId/runs', element: withSuspense(<RunsRoute />) },
              { path: '/projects/:projectId/runs/:runId', element: withSuspense(<RunDetailRoute />) },
              { path: '/projects/:projectId/templates', element: withSuspense(<TemplatesRoute />) },
              { path: '/projects/:projectId/sequence', element: withSuspense(<SequenceRoute />) },
              { path: '/projects/:projectId/rules', element: withSuspense(<RulesRoute />) },
            ],
          },
        ],
      },
    ],
  },

  { path: '*', element: <Navigate to="/" replace /> },
] }])
