let inventoryRoutePromise: Promise<typeof import('../../pages/inventory/ui/InventoryRoute')> | null = null
let runsRoutePromise: Promise<typeof import('../../pages/runs/ui/RunsRoute')> | null = null
let runDetailRoutePromise: Promise<typeof import('../../pages/runs/ui/RunDetailRoute')> | null = null
let templatesRoutePromise: Promise<typeof import('../../pages/templates/ui/TemplatesRoute')> | null = null
let partnersRoutePromise: Promise<typeof import('../../pages/partners/ui/PartnersRoute')> | null = null
let salesRoutePromise: Promise<typeof import('../../pages/sales/ui/SalesOrdersRoute')> | null = null
let sequenceRoutePromise: Promise<typeof import('../../pages/sequence/ui/SequenceRoute')> | null = null
let rulesRoutePromise: Promise<typeof import('../../pages/rules/ui/RulesRoute')> | null = null

export function preloadInventoryRoute() {
  inventoryRoutePromise ??= import('../../pages/inventory/ui/InventoryRoute')
  return inventoryRoutePromise
}

export function preloadRunsRoute() {
  runsRoutePromise ??= import('../../pages/runs/ui/RunsRoute')
  return runsRoutePromise
}

export function preloadRunDetailRoute() {
  runDetailRoutePromise ??= import('../../pages/runs/ui/RunDetailRoute')
  return runDetailRoutePromise
}

export function preloadTemplatesRoute() {
  templatesRoutePromise ??= import('../../pages/templates/ui/TemplatesRoute')
  return templatesRoutePromise
}

export function preloadSequenceRoute() {
  sequenceRoutePromise ??= import('../../pages/sequence/ui/SequenceRoute')
  return sequenceRoutePromise
}

export function preloadRulesRoute() {
  rulesRoutePromise ??= import('../../pages/rules/ui/RulesRoute')
  return rulesRoutePromise
}

export function preloadPartnersRoute() {
  partnersRoutePromise ??= import('../../pages/partners/ui/PartnersRoute')
  return partnersRoutePromise
}

export function preloadSalesRoute() {
  salesRoutePromise ??= import('../../pages/sales/ui/SalesOrdersRoute')
  return salesRoutePromise
}

let shipmentNoteRoutePromise: Promise<typeof import('../../pages/sales/ui/ShipmentNoteRoute')> | null = null

export function preloadShipmentNoteRoute() {
  shipmentNoteRoutePromise ??= import('../../pages/sales/ui/ShipmentNoteRoute')
  return shipmentNoteRoutePromise
}

let purchaseOrderPrintRoutePromise: Promise<typeof import('../../pages/inventory/ui/PurchaseOrderPrintRoute')> | null = null

export function preloadPurchaseOrderPrintRoute() {
  purchaseOrderPrintRoutePromise ??= import('../../pages/inventory/ui/PurchaseOrderPrintRoute')
  return purchaseOrderPrintRoutePromise
}

let quotePrintRoutePromise: Promise<typeof import('../../pages/sales/ui/QuotePrintRoute')> | null = null

export function preloadQuotePrintRoute() {
  quotePrintRoutePromise ??= import('../../pages/sales/ui/QuotePrintRoute')
  return quotePrintRoutePromise
}

let billingRoutePromise: Promise<typeof import('../../pages/billing/ui/BillingRoute')> | null = null
let invoicePrintRoutePromise: Promise<typeof import('../../pages/billing/ui/InvoicePrintRoute')> | null = null
let receivablesRoutePromise: Promise<typeof import('../../pages/billing/ui/ReceivablesRoute')> | null = null
let payablesRoutePromise: Promise<typeof import('../../pages/billing/ui/PayablesRoute')> | null = null
let crmRoutePromise: Promise<typeof import('../../pages/crm/ui/CrmRoute')> | null = null
let overviewRoutePromise: Promise<typeof import('../../pages/overview/ui/OverviewRoute')> | null = null

export function preloadBillingRoute() {
  billingRoutePromise ??= import('../../pages/billing/ui/BillingRoute')
  return billingRoutePromise
}

export function preloadInvoicePrintRoute() {
  invoicePrintRoutePromise ??= import('../../pages/billing/ui/InvoicePrintRoute')
  return invoicePrintRoutePromise
}

export function preloadReceivablesRoute() {
  receivablesRoutePromise ??= import('../../pages/billing/ui/ReceivablesRoute')
  return receivablesRoutePromise
}

export function preloadPayablesRoute() {
  payablesRoutePromise ??= import('../../pages/billing/ui/PayablesRoute')
  return payablesRoutePromise
}

export function preloadCrmRoute() {
  crmRoutePromise ??= import('../../pages/crm/ui/CrmRoute')
  return crmRoutePromise
}

export function preloadOverviewRoute() {
  overviewRoutePromise ??= import('../../pages/overview/ui/OverviewRoute')
  return overviewRoutePromise
}

let creditNotePrintRoutePromise: Promise<typeof import('../../pages/billing/ui/CreditNotePrintRoute')> | null = null

export function preloadCreditNotePrintRoute() {
  creditNotePrintRoutePromise ??= import('../../pages/billing/ui/CreditNotePrintRoute')
  return creditNotePrintRoutePromise
}

let partnerLedgerRoutePromise: Promise<typeof import('../../pages/billing/ui/PartnerLedgerRoute')> | null = null

export function preloadPartnerLedgerRoute() {
  partnerLedgerRoutePromise ??= import('../../pages/billing/ui/PartnerLedgerRoute')
  return partnerLedgerRoutePromise
}

let monthEndRoutePromise: Promise<typeof import('../../pages/billing/ui/MonthEndRoute')> | null = null

export function preloadMonthEndRoute() {
  monthEndRoutePromise ??= import('../../pages/billing/ui/MonthEndRoute')
  return monthEndRoutePromise
}

let statementsRoutePromise: Promise<typeof import('../../pages/billing/ui/StatementsRoute')> | null = null

export function preloadStatementsRoute() {
  statementsRoutePromise ??= import('../../pages/billing/ui/StatementsRoute')
  return statementsRoutePromise
}

let openingBalancesRoutePromise: Promise<typeof import('../../pages/billing/ui/OpeningBalancesRoute')> | null = null

export function preloadOpeningBalancesRoute() {
  openingBalancesRoutePromise ??= import('../../pages/billing/ui/OpeningBalancesRoute')
  return openingBalancesRoutePromise
}

let cashForecastRoutePromise: Promise<typeof import('../../pages/billing/ui/CashForecastRoute')> | null = null

export function preloadCashForecastRoute() {
  cashForecastRoutePromise ??= import('../../pages/billing/ui/CashForecastRoute')
  return cashForecastRoutePromise
}

let tradeStatusRoutePromise: Promise<typeof import('../../pages/billing/ui/TradeStatusRoute')> | null = null

export function preloadTradeStatusRoute() {
  tradeStatusRoutePromise ??= import('../../pages/billing/ui/TradeStatusRoute')
  return tradeStatusRoutePromise
}

let expensesRoutePromise: Promise<typeof import('../../pages/billing/ui/ExpensesRoute')> | null = null

export function preloadExpensesRoute() {
  expensesRoutePromise ??= import('../../pages/billing/ui/ExpensesRoute')
  return expensesRoutePromise
}

let collectionsRoutePromise: Promise<typeof import('../../pages/billing/ui/CollectionsRoute')> | null = null
let reminderPrintRoutePromise: Promise<typeof import('../../pages/billing/ui/ReminderPrintRoute')> | null = null

export function preloadCollectionsRoute() {
  collectionsRoutePromise ??= import('../../pages/billing/ui/CollectionsRoute')
  return collectionsRoutePromise
}

export function preloadReminderPrintRoute() {
  reminderPrintRoutePromise ??= import('../../pages/billing/ui/ReminderPrintRoute')
  return reminderPrintRoutePromise
}
