import type { Request } from '@playwright/test'

/**
 * Sales orders, invoices, payments, work orders and stock as the server answers them from the documents a spec gives (docs/architecture/adr/ADR-103-list-paging.md):
 * a page, one of them, the open ones, sums. A spec says only what the documents are, at the list's own address.
 */
interface Doc {
  status?: string
  partnerId?: string
  partnerName?: string
  issueDate?: string
  supplyAmount?: number
  balance?: number
  shipping?: string
  lines?: Record<string, unknown>[]
  [field: string]: unknown
}

// One document by its id too, but not what a spec answers for itself.
const READS = /^(\/api\/(?:sales-orders|sales-invoices|purchase-invoices))\/(?!candidates$|tax-export$|unbilled$)([^/]+)$/

const PAYMENT_READS = /^(\/api\/(?:customer|supplier)-payments)\/(search|open)$/
const REFUND_READS = /^(\/api\/(?:customer|supplier)-refunds)\/search$/
const STOCK_READS = /^(\/api\/inventories)\/([^/]+)$/
const LOT_READS = /^(\/api\/lots)\/([^/]+)$/
const QUALITY_READS = /^(\/api\/(?:quality-inspections|defects|warehouse-tasks|nonconformities))\/(?!defect-links$)([^/]+)$/
const RUN_READS = /^(\/api\/(?:production-runs|flow-runs))\/search$/
const DEAL_READS = /^(\/api\/opportunities)\/([^/]+)$/
const WORK_READS = /^(\/api\/work-orders)\/(search|open|totals)$/

/** The path a spec answers: the list's own for what is worked out from the list, else the one asked for. */
export function mockedPath(request: Request): string {
  const { pathname } = new URL(request.url())
  return request.method() === 'GET' ? (READS.exec(pathname) ?? WORK_READS.exec(pathname) ?? STOCK_READS.exec(pathname) ?? LOT_READS.exec(pathname) ?? QUALITY_READS.exec(pathname) ?? RUN_READS.exec(pathname) ?? DEAL_READS.exec(pathname) ?? PAYMENT_READS.exec(pathname) ?? REFUND_READS.exec(pathname))?.[1] ?? pathname : pathname
}

/** What the server answers when these are all the documents, newest first; undefined for any other address. */
export function documentAnswer(url: string, given: readonly unknown[]): unknown {
  const { pathname, searchParams } = new URL(url)
  const work = WORK_READS.exec(pathname)?.[2]
  if (work) return workOrderAnswer(work, searchParams, given as Record<string, unknown>[])
  const paid = PAYMENT_READS.exec(pathname)?.[2]
  if (paid) return paymentAnswer(paid, searchParams, given as Record<string, unknown>[])
  const rows = given as Record<string, unknown>[]
  if (REFUND_READS.test(pathname)) {
    const q = searchParams.get('q')?.trim().toLowerCase()
    return page(rows.filter((one) => !q || [one.refundNumber, one.paymentNumber, one.partnerName, one.reason]
      .some((text) => String(text ?? '').toLowerCase().includes(q))), searchParams)
  }
  // The value needs the items' costs: a spec that shows it answers the totals itself.
  const stock = STOCK_READS.exec(pathname)?.[2]
  if (stock && stock !== 'totals' && stock !== 'search') return rows.find((one) => one.inventoryId === decodeURIComponent(stock)) ?? null
  if (stock === 'search') return stockPage(rows, searchParams)
  if (stock) return { records: rows.length, value: 0, uncosted: 0, low: rows.filter((one) => one.stockLevel === 'low').length }
  if (RUN_READS.test(pathname)) {
    const q = searchParams.get('q')?.trim().toLowerCase()
    return page(rows.filter((one) => !q || [one.runNumber, one.workOrderNumber].some((text) => String(text ?? '').toLowerCase().includes(q))), searchParams)
  }
  const deals = dealAnswer(pathname, searchParams, rows)
  if (deals !== undefined) return deals
  const quality = qualityAnswer(pathname, searchParams, rows)
  if (quality !== undefined) return quality
  const lot = LOT_READS.exec(pathname)?.[2]
  if (lot === 'search') return lotPage(rows, searchParams)
  if (lot === 'expiry-outlook') return lotOutlook(rows)
  if (lot) return rows.find((one) => one.lotId === decodeURIComponent(lot)) ?? null
  const item = searchParams.get('itemId')
  if (item && /^\/api\/(inventories|lots)$/.test(pathname)) return rows.filter((one) => one.itemId === item)
  const what = READS.exec(pathname)?.[2]
  if (!what) return undefined
  const docs = given as Doc[]
  const live = docs.filter((one) => one.status !== 'cancelled')
  const partner = searchParams.get('partnerId')
  const theirs = (one: Doc) => !partner || one.partnerId === partner
  if (what === 'open') return live.filter((one) => theirs(one) && (one.balance ?? 0) > 0)
  if (what === 'partners') return [...new Map(docs.map((one) => [one.partnerId, one.partnerName]))].map(([partnerId, partnerName]) => ({ partnerId, partnerName }))
  if (what === 'to-ship') {
    const left = docs.filter((one) => one.status === 'confirmed' && one.shipping !== 'full')
    return { count: left.length, value: left.flatMap((one) => one.lines ?? []).reduce((sum, line) =>
      sum + Math.max(Number(line.quantity) - Number(line.shippedQuantity ?? 0), 0) * Number(line.unitPrice), 0) }
  }
  if (what === 'supply-totals') {
    const months = new Map<string, number>()
    live.filter((one) => theirs(one) && one.issueDate! >= searchParams.get('from')! && one.issueDate! <= searchParams.get('to')!)
      .forEach((one) => months.set(one.issueDate!.slice(0, 7), (months.get(one.issueDate!.slice(0, 7)) ?? 0) + (one.supplyAmount ?? 0)))
    return { supplyAmount: [...months.values()].reduce((sum, one) => sum + one, 0),
      months: [...months].sort().map(([month, supplyAmount]) => ({ month, supplyAmount })) }
  }
  if (what !== 'search') return docs.find((one) => (one.salesOrderId ?? one.invoiceId) === decodeURIComponent(what)) ?? null
  const status = searchParams.get('status')
  const q = searchParams.get('q')?.trim().toLowerCase()
  const said = (one: Record<string, unknown>) => ['orderNumber', 'invoiceNumber', 'supplierInvoiceNumber', 'partnerName', 'customerReference', 'shipmentNumber',
    'itemCode', 'itemName'].some((field) => String(one[field] ?? '').toLowerCase().includes(q ?? ''))
  return page(docs.filter((one) => theirs(one) && (!status || one.status === status) && (!q || said(one) || (one.lines ?? []).some(said))), searchParams)
}

function page(matching: unknown[], asked: URLSearchParams) {
  const from = Number(asked.get('cursor') ?? 0)
  const to = from + Number(asked.get('limit') ?? 100)
  return { items: matching.slice(from, to), nextCursor: to < matching.length ? String(to) : null }
}

function stockPage(rows: Record<string, unknown>[], asked: URLSearchParams): unknown {
  const q = asked.get('q')?.trim().toLowerCase()
  return page(rows.filter((one) => (!asked.get('itemId') || one.itemId === asked.get('itemId')) && (asked.get('low') !== 'true' || one.stockLevel === 'low')
    && (!q || [one.location, one.lotNo, one.itemId].some((text) => String(text ?? '').toLowerCase().includes(q)))), asked)
}

/** Deals: a page, one of them, what each stage adds up to, or the open ones; and the activities of one deal. */
function dealAnswer(pathname: string, asked: URLSearchParams, rows: Record<string, unknown>[]): unknown {
  if (pathname === '/api/crm-activities') return rows.filter((one) => !asked.get('opportunityId') || one.opportunityId === asked.get('opportunityId'))
  if (pathname === '/api/opportunities') return rows.filter((one) => asked.get('open') !== 'true' || (one.stage !== 'won' && one.stage !== 'lost'))
  const what = DEAL_READS.exec(pathname)?.[2]
  if (!what) return undefined
  const q = asked.get('q')?.trim().toLowerCase()
  const found = rows.filter((one) => !q || [one.opportunityNumber, one.title, one.partnerName].some((text) => String(text ?? '').toLowerCase().includes(q)))
  if (what === 'totals') return ['lead', 'qualified', 'proposal', 'won', 'lost'].map((stage) => {
    const there = found.filter((one) => one.stage === stage)
    return { stage, count: there.length, amount: there.reduce((sum, one) => sum + Number(one.expectedAmount ?? 0), 0),
      weighted: there.reduce((sum, one) => sum + Number(one.weightedAmount ?? 0), 0), unjudged: there.filter((one) => one.weightedAmount == null).length }
  })
  if (what !== 'search') return rows.find((one) => one.opportunityId === decodeURIComponent(what)) ?? null
  return page(found.filter((one) => !asked.get('stage') || one.stage === asked.get('stage')), asked)
}

/** Inspections, defects, nonconformities and warehouse tasks: a page, one of them, or the whole list with the server's conditions. */
function qualityAnswer(pathname: string, asked: URLSearchParams, rows: Record<string, unknown>[]): unknown {
  const what = QUALITY_READS.exec(pathname)
  if (!what && !/^\/api\/(warehouse-tasks|nonconformities)$/.test(pathname)) return undefined
  if (what && what[2] !== 'search') return rows.find((one) => (one.nonconformityId ?? one.taskId) === decodeURIComponent(what[2])) ?? null
  const matching = rows.filter((one) => ['status', 'disposition', 'productionRunId', 'workOrderId', 'assignedTo']
    .every((field) => !asked.get(field) || one[field] === asked.get(field)) && (asked.get('unassigned') !== 'true' || !one.assignedTo))
  if (!what) return matching
  const q = asked.get('q')?.trim().toLowerCase()
  const from = asked.get('from')
  return page(matching.filter((one) => (!from || new Date(String(one.inspectedAt ?? one.loggedAt)) >= new Date(from))
    && (!q || ['ncrNo', 'title', 'taskNo', 'fromLocation', 'toLocation', 'lotNo', 'itemCode', 'itemName']
      .some((field) => String(one[field] ?? '').toLowerCase().includes(q)))), asked)
}

function lotPage(rows: Record<string, unknown>[], asked: URLSearchParams): unknown {
  const q = asked.get('q')?.trim().toLowerCase()
  const status = asked.get('status')
  return page(rows.filter((one) => (!status || (status === 'open' ? one.lotStatus !== 'closed' : one.lotStatus === status))
    && (!q || [one.lotNo, one.itemId].some((text) => String(text ?? '').toLowerCase().includes(q)))), asked)
}

/** By the browser's date in UTC; the eight weeks from today. */
function lotOutlook(rows: Record<string, unknown>[]): unknown {
  const day = (from: number) => new Date(Date.now() + from * 86_400_000).toISOString().slice(0, 10)
  const held = rows.filter((one) => one.expiryDate && Number(one.quantityOnHand) > 0 && one.lotStatus !== 'closed')
    .sort((left, right) => String(left.expiryDate).localeCompare(String(right.expiryDate)))
  const between = (from: string, to: string) => held.filter((one) => String(one.expiryDate) >= from && String(one.expiryDate) <= to)
  return { expired: between('', day(-1)), later: between(day(56), '9999-12-31').length,
    weeks: Array.from({ length: 8 }, (_, week) => ({ from: day(week * 7), to: day(week * 7 + 6), lots: between(day(week * 7), day(week * 7 + 6)) })) }
}

function paymentAnswer(what: string, asked: URLSearchParams, payments: Record<string, unknown>[]): unknown {
  const open = payments.filter((one) => one.status === 'recorded' && Number(one.unapplied) > 0)
  if (what === 'open') return open
  const q = asked.get('q')?.trim().toLowerCase()
  return page((asked.get('open') === 'true' ? open : payments).filter((one) => !q
    || [one.paymentNumber, one.partnerName, one.reference].some((text) => String(text ?? '').toLowerCase().includes(q))), asked)
}

function workOrderAnswer(what: string, asked: URLSearchParams, orders: Record<string, unknown>[]): unknown {
  const open = orders.filter((one) => one.workOrderStatus !== 'completed' && one.workOrderStatus !== 'cancelled')
  if (what === 'open') return open
  if (what === 'totals') return { total: orders.length, open: open.length, inProgress: open.filter((one) => one.workOrderStatus === 'in_progress').length,
    late: open.filter((one) => one.plannedEndAt && new Date(String(one.plannedEndAt)) < new Date()).length }
  const status = asked.get('status')
  const q = asked.get('q')?.trim().toLowerCase()
  return page(orders.filter((one) => (!status || one.workOrderStatus === status)
    && (!q || [one.workOrderNumber, one.workOrderTitle].some((text) => String(text ?? '').toLowerCase().includes(q)))), asked)
}
