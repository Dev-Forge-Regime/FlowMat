import type {
  MonthCustomerDto, MonthInvoiceResultDto, TaxType,
} from '../../../entities/billing/api/useBilling'
import { t } from '../../../shared/i18n/t'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { invoiceTotals } from './billingModel'

/** What the person changed on the list: customers left out, and tax types other than the last one used. */
export interface MonthChoices {
  leftOut: ReadonlySet<string>
  taxTypes: Readonly<Record<string, TaxType>>
}

/** The month before the one a day (2041-09-30) is in. */
export function monthBefore(day: string): string {
  const [year, month] = day.split('-').map(Number)
  return month === 1 ? `${year - 1}-12` : `${year}-${String(month - 1).padStart(2, '0')}`
}

/** The first and last day of a month like 2041-02. */
export function monthDays(month: string): { from: string; to: string } {
  const [year, at] = month.split('-').map(Number)
  return { from: `${month}-01`, to: `${month}-${String(new Date(Date.UTC(year, at, 0)).getUTCDate()).padStart(2, '0')}` }
}

export function taxTypeOf(customer: MonthCustomerDto, choices: MonthChoices): TaxType {
  return choices.taxTypes[customer.partnerId] ?? customer.taxType
}

/** The customers an invoice would be issued for: every one that can have one and was not left out. */
export function chosenCustomers(customers: MonthCustomerDto[], choices: MonthChoices): MonthCustomerDto[] {
  return customers.filter((one) => !one.blocked && !choices.leftOut.has(one.partnerId))
}

/** The chosen customers' totals together; the tax is cut to the won on each invoice, then added. */
export function monthTotals(customers: MonthCustomerDto[], choices: MonthChoices): { supply: number; tax: number; total: number } {
  return chosenCustomers(customers, choices).map((one) => invoiceTotals([one.supplyAmount], taxTypeOf(one, choices)))
    .reduce((sum, one) => ({ supply: sum.supply + one.supply, tax: sum.tax + one.tax, total: sum.total + one.total }),
      { supply: 0, tax: 0, total: 0 })
}

export function blockedText(blocked: NonNullable<MonthCustomerDto['blocked']>): string {
  switch (blocked) {
    case 'not_customer': return t('Not a customer any more. Turn the customer role on in Partners.')
    case 'too_many_shipments': return t('More than 100 shipments. Issue them in parts under Invoices.')
    case 'nothing_to_charge': return t('Nothing to charge: every line is 0.')
  }
}

export function skippedText(row: MonthInvoiceResultDto['rows'][number]): string {
  switch (row.reason) {
    case 'already_invoiced': return t('Somebody invoiced one of these shipments meanwhile. Look at what is left.')
    case 'shipment_cancelled': return t('One of these shipments was cancelled meanwhile. Look at what is left.')
    default: return translateServerMessage(row.message ?? '') || t('Something went wrong.')
  }
}
