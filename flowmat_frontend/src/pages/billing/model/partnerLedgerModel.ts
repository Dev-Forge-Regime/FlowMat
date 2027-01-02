import type { LedgerEntryDto, LedgerKind, LedgerSide, PartnerLedgerDto } from '../../../entities/billing/api/usePartnerLedger'
import { t } from '../../../shared/i18n/t'
import { csvCell } from '../../inventory/model/ledgerModel'
import { won } from './billingModel'

export function kindText(kind: LedgerKind): string {
  switch (kind) {
    case 'invoice': return t('Sales invoice')
    case 'opening_balance': return t('Opening balance')
    case 'credit_note': return t('Sales credit note')
    case 'write_off': return t('Bad debt')
    case 'payment': return t('Payment received')
    case 'refund': return t('Refund')
    case 'purchase_invoice': return t('Purchase invoice')
    case 'supplier_payment': return t('Payment to supplier')
    case 'offset': return t('Offset with return credits')
    case 'purchase_credit_note': return t('Purchase credit note')
    case 'supplier_refund': return t('Money back from supplier')
  }
}

/** What an entry is, in words: a cancellation and a cancelled entry are told apart by them, not by colour. */
export function entryText(entry: LedgerEntryDto): string {
  const kind = kindText(entry.kind)
  if (entry.cancellation) return t('Cancellation: {kind}', { kind })
  return entry.cancelled ? t('{kind} (cancelled later)', { kind }) : kind
}

/** What a balance below zero is: money ahead of the invoices. Empty when not below zero. */
export function aheadText(value: number, side: LedgerSide): string {
  if (value >= 0) return ''
  return side === 'receivable' ? t('received ahead from the customer') : t('paid ahead to the supplier')
}

/** A balance with its meaning, so that a minus is never left to be read as one. */
export function balanceText(value: number, side: LedgerSide): string {
  return value < 0 ? `${won(-value)} (${aheadText(value, side)})` : won(value)
}

export function ledgerTotals(entries: LedgerEntryDto[]): { increase: number; decrease: number } {
  return entries.reduce((sum, one) => ({ increase: sum.increase + one.increase, decrease: sum.decrease + one.decrease }),
    { increase: 0, decrease: 0 })
}

/**
 * The statement as CSV for a spreadsheet: amounts stay numbers, and text that would open as a formula is kept as text. It
 * starts with a byte order mark so that Korean text is read right.
 */
export function ledgerStatementCsv(ledger: PartnerLedgerDto): string {
  const totals = ledgerTotals(ledger.entries)
  const rows: (string | number | null)[][] = [
    [t('Partner'), ledger.partnerName],
    [t('Ledger of'), ledger.side === 'receivable' ? t('Money owed to us') : t('Money we owe')],
    [t('First day'), ledger.from ?? t('the beginning')],
    [t('Last day'), ledger.to],
    [],
    [t('Date'), t('Entry'), t('Number'), t('Related number'), t('Increase'), t('Decrease'), t('Balance'), t('Note')],
    [null, t('Balance brought forward'), null, null, null, null, ledger.openingBalance, aheadText(ledger.openingBalance, ledger.side)],
    ...ledger.entries.map((one) => [one.date, entryText(one), one.number, one.relatedNumber, one.increase || null,
      one.decrease || null, one.balance, aheadText(one.balance, ledger.side)]),
    [null, t('Total'), null, null, totals.increase, totals.decrease, null, null],
    [ledger.to, t('Closing balance'), null, null, null, null, ledger.closingBalance, aheadText(ledger.closingBalance, ledger.side)],
  ]
  return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** A file name a disk takes, from the partner's name. */
export function ledgerFileName(ledger: PartnerLedgerDto): string {
  const name = ledger.partnerName.replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60)
  return `ledger-${ledger.side}-${name}-${ledger.to}.csv`
}
