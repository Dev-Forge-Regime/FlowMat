import { useRef, useState } from 'react'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import {
  useBankWithdrawalImport, usePayeeMemory, type BankWithdrawalImportDto, type BankWithdrawalRowInput, type BankWithdrawalRowResult,
  type BankWithdrawalStatus,
} from '../../../entities/billing/api/useBankWithdrawals'
import type { PurchaseInvoiceDto } from '../../../entities/billing/api/usePurchases'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'
import { won } from '../model/billingModel'
import { forget, pickedCsv, remember, remembered, statementRows, type Picked } from '../model/columnChoice'
import { ColumnPicker } from './ColumnPicker'
import { ReversalNote } from './ReversalNote'
import { heldBack, reversals, type StatementLine } from '../model/reversals'
import { planPayments, withdrawalOpposites, withdrawalRowsFromCsv, type PlannedPayment } from '../model/bankWithdrawalModel'
import { openInvoices } from '../model/paymentModel'

function statusText(status: BankWithdrawalStatus): string {
  switch (status) {
    case 'match': return t('matched')
    case 'ambiguous': return t('choose')
    case 'unmatched': return t('no match')
    case 'error': return t('problem')
    case 'recorded': return t('recorded')
    case 'already': return t('already recorded')
    case 'duplicate': return t('not recorded: the same payment is there')
    case 'skipped': return t('not picked')
  }
}

/** A row the check can be sure enough of to pick: the whole name, and no payment like it already there. */
const sure = (one: BankWithdrawalRowResult) => one.status === 'match' && !one.needsConfirmation && !one.duplicateOf

/**
 * Withdrawals from a bank statement as supplier payments (docs/architecture/adr/ADR-095-bank-withdrawals.md): the file is checked
 * first; only ticked rows are recorded. Wages, fees and other money that went to no supplier stay unticked.
 */
export function BankWithdrawalPanel({ projectId, suppliers, invoices }: {
  projectId: string; suppliers: PartnerDto[]; invoices: PurchaseInvoiceDto[]
}) {
  const withdrawals = useBankWithdrawalImport(projectId)
  const [rows, setRows] = useState<BankWithdrawalRowInput[]>([])
  const [checked, setChecked] = useState<BankWithdrawalImportDto | null>(null)
  /** The supplier the person chose over the check's own, by row. */
  const [choices, setChoices] = useState<Record<number, string>>({})
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set())
  /** The file's lines the other way (ADR-100); a row that came back is not ticked by itself. */
  const [others, setOthers] = useState<StatementLine[]>([])
  const [fileError, setFileError] = useState<string | null>(null)
  /** The file's rows while its columns wait to be picked, and the columns in use once they are. */
  const [picking, setPicking] = useState<string[][] | null>(null)
  const [used, setUsed] = useState<{ rows: string[][]; picked: Picked } | null>(null)
  const [done, setDone] = useState<BankWithdrawalImportDto | null>(null)
  /** The latest file or choice; a slower answer to an earlier one says nothing. */
  const latest = useRef(0)
  const active = suppliers.filter((one) => one.active)
  const shown = done ?? checked
  const backOf = (found: BankWithdrawalRowInput[], lines: StatementLine[]) =>
    reversals(found.map((one) => ({ date: one.paidOn, amount: one.amount, name: one.payee, memo: one.memo })), lines)
  const back = backOf(rows, others)
  const supplierOf = (one: BankWithdrawalRowResult) => choices[one.row] ?? one.partnerId ?? ''
  const selectable = (one: BankWithdrawalRowResult) => one.status !== 'error' && one.status !== 'already' && Boolean(supplierOf(one))
  const toRecord = checked?.rows.filter((one) => picked.has(one.row) && selectable(one)) ?? []
  const plan = planPayments(toRecord.map((one) => ({ row: one.row, partnerId: supplierOf(one), amount: one.amount ?? 0 })),
    (partnerId) => openInvoices(invoices, partnerId))

  function check(sent: BankWithdrawalRowInput[], mine: number, then: (result: BankWithdrawalImportDto) => void) {
    withdrawals.mutate({ rows: sent, dryRun: true }, { onSuccess: (result) => { if (mine === latest.current) then(result) } })
  }

  async function read(file: TableFile | undefined) {
    const mine = ++latest.current
    setChecked(null)
    setDone(null)
    setChoices({})
    setPicked(new Set())
    setFileError(null)
    setPicking(null)
    setUsed(null)
    withdrawals.reset()
    if (!file) return
    let text: string
    try {
      text = await file.text()
    } catch {
      if (mine === latest.current) setFileError(t('The file could not be read. Choose it again.'))
      return
    }
    if (mine !== latest.current) return
    const table = statementRows(text)
    const parsed = withdrawalRowsFromCsv(text)
    if (parsed.ok) {
      const lines = withdrawalOpposites(text)
      setOthers(lines)
      begin(parsed.rows, mine, lines)
      return
    }
    if (parsed.error === 'noColumns') {
      const before = remembered('withdrawal', table)
      if (before && take(table, before, mine)) return
      setPicking(table)
    }
    setFileError(parsed.error === 'noColumns' ? t('The file needs date, withdrawal amount and payee columns.')
      : parsed.error === 'noRows' ? t('The file has no withdrawals.') : t('The file is not one that can be read.'))
  }

  /** Reads the file by the picked columns; false when nothing is left to read that way. */
  function take(table: string[][], picked: Picked, mine: number): boolean {
    const parsed = withdrawalRowsFromCsv(pickedCsv('withdrawal', table, picked))
    if (!parsed.ok) return false
    setPicking(null)
    setFileError(null)
    setUsed({ rows: table, picked })
    setOthers([])
    begin(parsed.rows, mine, [])
    return true
  }

  // What was checked, chosen or ticked belonged to the rows read before.
  function clear() {
    setChecked(null)
    setDone(null)
    setChoices({})
    setPicked(new Set())
  }

  function begin(found: typeof rows, mine: number, lines: StatementLine[]) {
    clear()
    setRows(found)
    check(found, mine, (result) => {
      setChecked(result)
      const returned = backOf(found, lines)
      setPicked(new Set(result.rows.filter((one) => sure(one) && !heldBack(returned.get(one.row - 1)))
        .map((one) => one.row)))
    })
  }

  // Another supplier can have a payment like this already, so the choice is checked again before it is ticked.
  function choose(row: number, partnerId: string) {
    const next = { ...choices, [row]: partnerId }
    setChoices(next)
    const without = new Set(picked)
    without.delete(row)
    setPicked(without)
    if (!partnerId) return
    const mine = ++latest.current
    check(rows.map((one, index) => ({ ...one, partnerId: next[index + 1] || null })), mine, (result) => {
      setChecked(result)
      const found = result.rows.find((one) => one.row === row)
      if (found && found.status === 'match' && !found.duplicateOf && !heldBack(back.get(row - 1))) setPicked((now) => new Set(now).add(row))
    })
  }

  function record() {
    if (!checked) return
    const ticked = new Map(toRecord.map((one) => [one.row, one]))
    const sent = rows.map((row, index) => {
      const one = ticked.get(index + 1)
      return { ...row, partnerId: one ? supplierOf(one) : null, allowDuplicate: Boolean(one?.duplicateOf) }
    })
    withdrawals.mutate({ rows: sent, dryRun: false }, { onSuccess: setDone })
  }

  return <section aria-label={t('Bank withdrawals')} className="ui-grid billing-panel">
    <h2 className="ui-flush">{t('Bank withdrawals')}</h2>
    <p className="inspector-hint">{t('Choose a bank statement, as Excel (.xlsx) or CSV. Its withdrawals are matched to suppliers by the payee; tick the ones that paid a supplier, then record. Each pays the invoices that fall due first.')}</p>
    <TableFileInput webTables caption={t('Bank statement file for payments')} accepts={(csv) => withdrawalRowsFromCsv(csv).ok}
      onFile={(file) => void read(file)} />
    {fileError && <p role="alert">{fileError}</p>}
    {picking && <ColumnPicker side="withdrawal" rows={picking} onPick={(picked) => {
      if (take(picking, picked, ++latest.current)) remember('withdrawal', picking, picked)
      else setFileError(t('The file has no withdrawals.'))
    }} />}
    {used && <p className="inspector-hint">{t('Read with the columns chosen for a file like this.')}{' '}
      <button type="button" data-act="tiny" disabled={withdrawals.isPending} onClick={() => {
        forget('withdrawal', used.rows, used.picked)
        ++latest.current
        setUsed(null)
        clear()
        setPicking(used.rows)
      }}>{t('Choose the columns again')}</button></p>}
    {withdrawals.isError && <p role="alert">{errorMessage(withdrawals.error)}</p>}
    {withdrawals.isPending && <p>{t('Reading the withdrawals...')}</p>}
    {shown && <>
      <p role="status">{done
        ? t('Recorded {recorded}; {already} were recorded before; {left} not recorded.',
          { recorded: done.recorded, already: done.already, left: done.rows.length - done.recorded - done.already })
        : t('{matched} matched a supplier, {unmatched} did not, {errors} with problems.',
          { matched: shown.matched, unmatched: shown.unmatched, errors: shown.errors })}</p>
      <div className="ui-scroller">
        <table aria-label={t('Withdrawals')} data-width="full" className="billing-statement" data-align="left">
          <thead><tr><th>{t('Record')}</th><th>{t('Paid on')}</th><th>{t('Amount')}</th><th>{t('Payee')}</th><th>{t('Supplier')}</th>
            <th>{t('Status')}</th></tr></thead>
          <tbody>{shown.rows.map((one) => <tr key={one.row}>
            <td>{!done && <input type="checkbox" aria-label={t('Record withdrawal {n}', { n: one.row })}
              disabled={!selectable(one) || withdrawals.isPending} checked={picked.has(one.row) && selectable(one)}
              onChange={(event) => {
                const next = new Set(picked)
                if (event.target.checked) next.add(one.row)
                else next.delete(one.row)
                setPicked(next)
              }} />}</td>
            <td>{one.paidOn ?? '—'}</td>
            <td>{one.amount == null ? '—' : won(one.amount)}</td>
            <td>{one.payee ?? '—'}</td>
            <td>{done || one.status === 'already' || !one.amount || !one.paidOn ? (one.partnerName ?? '—')
              : <select aria-label={t('Supplier of withdrawal {n}', { n: one.row })} value={supplierOf(one)}
                onChange={(event) => choose(one.row, event.target.value)}>
                <option value="">{t('Choose a supplier')}</option>
                {[...one.candidates.map((c) => c.partnerId), ...active.map((c) => c.partnerId)]
                  .filter((id, at, all) => all.indexOf(id) === at)
                  .map((id) => <option key={id} value={id}>{active.find((c) => c.partnerId === id)?.partnerName
                    ?? one.candidates.find((c) => c.partnerId === id)?.partnerName}</option>)}
              </select>}</td>
            <td>
              <span>{statusText(one.status)}{one.paymentNumber ? ` · ${one.paymentNumber}` : ''}</span>
              {done && one.message && (one.status === 'error' || one.status === 'duplicate') &&
                <span className="inspector-hint">{translateServerMessage(one.message)}</span>}
              {!done && one.status === 'error' && one.message && <span className="inspector-hint">{translateServerMessage(one.message)}</span>}
              {!done && one.needsConfirmation && <span className="inspector-hint">{one.remembered
                ? t('the supplier chosen before; confirm')
                : one.message === 'Another supplier was chosen for this name before; check it.'
                  ? translateServerMessage(one.message) : t('part of the name; confirm')}</span>}
              {!done && one.duplicateOf && <span className="inspector-hint">{t('{number} already paid this; tick to record it too.',
                { number: one.duplicateOf })}</span>}
              {back.has(one.row - 1) && <ReversalNote found={back.get(one.row - 1)!} side="withdrawal"
                recordedAs={one.status === 'already' || one.status === 'recorded' ? one.paymentNumber : null} />}
              {!done && picked.has(one.row) && plan.has(one.row) && <PlanText plan={plan.get(one.row) as PlannedPayment} />}
            </td>
          </tr>)}</tbody>
        </table>
      </div>
      {!done && <button type="button" data-align="start" disabled={withdrawals.isPending || toRecord.length === 0} onClick={record}>
        {t('Record {count} payments', { count: toRecord.length })}</button>}
    </>}
    <RememberedPayees projectId={projectId} />
  </section>
}

/** The payee names remembered from earlier picks (ADR-097), each with a way to forget it. */
function RememberedPayees({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)
  const { list, forget } = usePayeeMemory(projectId, open)
  const rows = list.data ?? []
  return <details aria-label={t('Remembered payee names')} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="ui-click">{t('Remembered payee names')}</summary>
    <p className="inspector-hint">{t('A supplier you choose for a payee name is suggested next time, for you to tick. A name used for two suppliers is left for you to choose.')}</p>
    {(list.isError || forget.isError) && <p role="alert">{errorMessage(list.error ?? forget.error)}</p>}
    {list.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('No name is remembered yet.')}</p>}
    {rows.length > 0 && <table aria-label={t('Remembered payee names')} data-width="full" data-align="left">
      <thead><tr><th>{t('Payee')}</th><th>{t('Supplier')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{rows.map((one) => <tr key={one.memoryId}>
        <td>{one.payee}</td>
        <td>{one.partnerName}{!one.active && <span className="ui-aside">· {t('switched off')}</span>}</td>
        <td><button type="button" disabled={forget.isPending} aria-label={t('Forget {name} for {customer}',
          { name: one.payee, customer: one.partnerName })} onClick={() => forget.mutate(one.memoryId)}>{t('Forget')}</button></td>
      </tr>)}</tbody>
    </table>}
  </details>
}

/** Where a ticked withdrawal would go; what no invoice takes is shown as such. */
function PlanText({ plan }: { plan: PlannedPayment }) {
  return <span className="inspector-hint">
    {[...plan.shares.map((share) => `${share.invoiceNumber} ${won(share.amount)}`),
      ...(plan.left > 0 ? [t('On no invoice: {amount}', { amount: won(plan.left) })] : [])].join(' · ')}
  </span>
}
