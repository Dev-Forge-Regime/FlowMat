import { useRef, useState } from 'react'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import {
  useBankDepositImport, useDepositorMemory, type BankDepositImportDto, type BankDepositRowInput, type BankDepositStatus,
} from '../../../entities/billing/api/useBankDeposits'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'
import { won } from '../model/billingModel'
import { forget, pickedCsv, remember, remembered, statementRows, type Picked } from '../model/columnChoice'
import { ColumnPicker } from './ColumnPicker'
import { ReversalNote } from './ReversalNote'
import { heldBack, reversals, type StatementLine } from '../model/reversals'
import { depositOpposites, depositRowsFromCsv } from '../model/bankDepositModel'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'

function statusText(status: BankDepositStatus): string {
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

/**
 * Deposits from a bank statement as customer payments (docs/architecture/adr/ADR-073-bank-deposits.md): the file is checked
 * first, each deposit matched to a customer by the depositor's name or chosen here, and recorded only when asked. The same file
 * sent again records nothing twice.
 */
export function BankDepositPanel({ projectId, customers }: { projectId: string; customers: PartnerDto[] }) {
  const deposits = useBankDepositImport(projectId)
  const [rows, setRows] = useState<BankDepositRowInput[]>([])
  const [checked, setChecked] = useState<BankDepositImportDto | null>(null)
  const [choices, setChoices] = useState<Record<number, string>>({})
  /** Rows whose suggestion the person said yes to, or chose over (ADR-093). */
  const [confirmed, setConfirmed] = useState<ReadonlySet<number>>(new Set())
  /** Rows the person said to record although a payment like them is there. */
  const [anyway, setAnyway] = useState<ReadonlySet<number>>(new Set())
  /** The file's lines the other way, and the rows the person said did not come back (ADR-100). */
  const [others, setOthers] = useState<StatementLine[]>([])
  const [released, setReleased] = useState<ReadonlySet<number>>(new Set())
  const [fileError, setFileError] = useState<string | null>(null)
  /** The file's rows while its columns wait to be picked, and the columns in use once they are. */
  const [picking, setPicking] = useState<string[][] | null>(null)
  const [used, setUsed] = useState<{ rows: string[][]; picked: Picked } | null>(null)
  const [done, setDone] = useState<BankDepositImportDto | null>(null)
  /** The latest file chosen; a slower read of an earlier one says nothing. */
  const chosen = useRef(0)
  const active = customers.filter((one) => one.active)
  const shown = done ?? checked
  const waiting = (one: BankDepositImportDto['rows'][number]) => Boolean(one.needsConfirmation) && !confirmed.has(one.row)
  const back = reversals(rows.map((one) => ({ date: one.receivedOn, amount: one.amount, name: one.depositor, memo: one.memo })),
    others)
  const held = (row: number) => heldBack(back.get(row - 1)) && !released.has(row)
  // The warning is about the customer the check found; another choice is checked again on recording.
  const twice = (one: BankDepositImportDto['rows'][number]) =>
    Boolean(one.duplicateOf) && choices[one.row] === one.partnerId && !anyway.has(one.row)
  const toRecord = checked?.rows.filter((one) => one.status !== 'error' && one.status !== 'already' && choices[one.row]
    && !waiting(one) && !twice(one) && !held(one.row)).length ?? 0
  const refused = done?.rows.filter((one) => one.status === 'duplicate') ?? []
  const unconfirmed = checked?.rows.filter((one) => one.status === 'match' && waiting(one)).length ?? 0

  async function read(file: TableFile | undefined) {
    const mine = ++chosen.current
    setChecked(null)
    setDone(null)
    setChoices({})
    setConfirmed(new Set())
    setAnyway(new Set())
    setFileError(null)
    setPicking(null)
    setUsed(null)
    if (!file) return
    let text: string
    try {
      text = await file.text()
    } catch {
      if (mine === chosen.current) setFileError(t('The file could not be read. Choose it again.'))
      return
    }
    if (mine !== chosen.current) return
    const table = statementRows(text)
    const parsed = depositRowsFromCsv(text)
    if (parsed.ok) {
      setOthers(depositOpposites(text))
      begin(parsed.rows, mine)
      return
    }
    if (parsed.error === 'noColumns') {
      const before = remembered('deposit', table)
      if (before && take(table, before, mine)) return
      setPicking(table)
    }
    setFileError(parsed.error === 'noColumns' ? t('The file needs date, deposit amount and depositor columns.')
      : parsed.error === 'noRows' ? t('The file has no deposits.') : t('The file is not one that can be read.'))
  }

  /** Reads the file by the picked columns; false when nothing is left to read that way. */
  function take(table: string[][], picked: Picked, mine: number): boolean {
    const parsed = depositRowsFromCsv(pickedCsv('deposit', table, picked))
    if (!parsed.ok) return false
    setPicking(null)
    setFileError(null)
    setUsed({ rows: table, picked })
    // Only the chosen columns are read, so the other way is known only from amounts written with a minus.
    setOthers([])
    begin(parsed.rows, mine)
    return true
  }

  // What was checked, chosen or ticked belonged to the rows read before.
  function clear() {
    setChecked(null)
    setDone(null)
    setChoices({})
    setConfirmed(new Set())
    setAnyway(new Set())
    setReleased(new Set())
  }

  function begin(found: typeof rows, mine: number) {
    clear()
    setRows(found)
    deposits.mutate({ rows: found, dryRun: true }, {
      onSuccess: (result) => {
        // A later file or choice of columns has taken over.
        if (mine !== chosen.current) return
        setChecked(result)
        setChoices(Object.fromEntries(result.rows.filter((one) => one.partnerId).map((one) => [one.row, one.partnerId as string])))
      },
    })
  }

  function record() {
    // A suggestion nobody confirmed is sent without a customer, and so is not recorded.
    const unsure = new Set(checked?.rows.filter(waiting).map((one) => one.row))
    const chosen = rows.map((row, index) => ({ ...row, partnerId: unsure.has(index + 1) ? null : choices[index + 1] || null }))
    send(chosen, new Set(chosen.flatMap((row, index) => (row.partnerId && anyway.has(index + 1) ? [index + 1] : []))))
  }

  // What may be recorded twice goes with each sending, from the ticks as they are now; the rows kept never hold it.
  function send(chosen: BankDepositRowInput[], allowed: ReadonlySet<number>) {
    setRows(chosen)
    const sent = chosen.map((row, index) => ({ ...row, ...(allowed.has(index + 1) ? { allowDuplicate: true } : {}),
      ...(held(index + 1) ? { skip: true } : {}) }))
    deposits.mutate({ rows: sent, dryRun: false }, { onSuccess: (result) => { setAnyway(new Set()); setDone(result) } })
  }

  // The rows refused as already there, sent again with the ticked ones allowed; the rest answer as recorded before.
  function recordAnyway() {
    const allowed = new Map(refused.filter((one) => anyway.has(one.row)).map((one) => [one.row, one.partnerId]))
    send(rows.map((row, index) => (allowed.has(index + 1) ? { ...row, partnerId: allowed.get(index + 1) ?? null } : row)),
      new Set(allowed.keys()))
  }

  const tick = (row: number, on: boolean) => {
    const next = new Set(anyway)
    if (on) next.add(row)
    else next.delete(row)
    setAnyway(next)
  }

  return <section aria-label={t('Bank deposits')} className="ui-grid billing-panel">
    <h2 className="ui-flush">{t('Bank deposits')}</h2>
    <p className="inspector-hint">{t('Choose a bank statement, as Excel (.xlsx) or CSV. Each deposit is matched to a customer by the depositor; check them, then record. It pays the invoices that fall due first.')}</p>
    <TableFileInput webTables caption={t('Bank statement file')} accepts={(csv) => depositRowsFromCsv(csv).ok}
      onFile={(file) => void read(file)} />
    {fileError && <p role="alert">{fileError}</p>}
    {picking && <ColumnPicker side="deposit" rows={picking} onPick={(picked) => {
      if (take(picking, picked, ++chosen.current)) remember('deposit', picking, picked)
      else setFileError(t('The file has no deposits.'))
    }} />}
    {used && <p className="inspector-hint">{t('Read with the columns chosen for a file like this.')}{' '}
      <button type="button" data-act="tiny" disabled={deposits.isPending} onClick={() => {
        forget('deposit', used.rows, used.picked)
        ++chosen.current
        setUsed(null)
        clear()
        setPicking(used.rows)
      }}>{t('Choose the columns again')}</button></p>}
    {deposits.isError && <p role="alert">{errorMessage(deposits.error)}</p>}
    {deposits.isPending && <p>{t('Reading the deposits...')}</p>}
    {shown && <>
      <p role="status">{done
        ? t('Recorded {recorded}; {already} were recorded before; {unmatched} left without a customer.',
          { recorded: done.recorded, already: done.already, unmatched: done.unmatched })
        : t('{matched} matched, {unmatched} need a customer, {errors} with problems.',
          { matched: shown.matched, unmatched: shown.unmatched, errors: shown.errors })}</p>
      <div className="ui-scroller">
      <table aria-label={t('Deposits')} data-width="full" className="billing-statement" data-align="left">
        <thead><tr><th>#</th><th>{t('Received on')}</th><th>{t('Amount')}</th><th>{t('Depositor')}</th><th>{t('Customer')}</th><th>{t('Status')}</th></tr></thead>
        <tbody>{shown.rows.map((one) => <tr key={one.row}>
          <td>{one.row}</td>
          <td>{one.receivedOn ?? '—'}</td>
          <td>{one.amount == null ? '—' : won(one.amount)}</td>
          <td>{one.depositor ?? '—'}</td>
          <td>{done || one.status === 'error' || one.status === 'already' ? (one.partnerName ?? '—')
            : <select aria-label={t('Customer of deposit {n}', { n: one.row })} value={choices[one.row] ?? ''}
              onChange={(event) => {
                setChoices({ ...choices, [one.row]: event.target.value })
                setConfirmed(new Set(confirmed).add(one.row))
                // "Record it too" was said about the customer chosen before.
                tick(one.row, false)
              }}>
              <option value="">{t('Choose a customer')}</option>
              {[...one.candidates.map((c) => c.partnerId), ...active.map((c) => c.partnerId)]
                .filter((id, at, all) => all.indexOf(id) === at)
                .map((id) => <option key={id} value={id}>{active.find((c) => c.partnerId === id)?.partnerName
                  ?? one.candidates.find((c) => c.partnerId === id)?.partnerName}</option>)}
            </select>}</td>
          <td title={one.message ?? undefined}>{statusText(one.status)}{one.paymentNumber ? ` · ${one.paymentNumber}` : ''}
            {one.status === 'error' && one.message && <span className="inspector-hint">{translateServerMessage(one.message)}</span>}
            {!done && one.status === 'match' && one.needsConfirmation && choices[one.row] === one.partnerId && <label className="ui-check-tight">
              <input type="checkbox" aria-label={t('Confirm the suggested customer of deposit {n}', { n: one.row })}
                checked={confirmed.has(one.row)} onChange={(event) => {
                  const next = new Set(confirmed)
                  if (event.target.checked) next.add(one.row)
                  else next.delete(one.row)
                  setConfirmed(next)
                }} />
              {one.remembered ? t('remembered; confirm') : t('part of the name; confirm')}</label>}
            {(one.status === 'duplicate' || (!done && one.status === 'match' && one.duplicateOf && choices[one.row] === one.partnerId))
              && <label className="ui-check-tight">
                <input type="checkbox" aria-label={t('Record deposit {n} too', { n: one.row })} checked={anyway.has(one.row)}
                  onChange={(event) => tick(one.row, event.target.checked)} />
                {t('{number} already has this; tick to record it too.', { number: one.duplicateOf ?? '' })}</label>}
            {back.has(one.row - 1) && <ReversalNote found={back.get(one.row - 1)!} side="deposit"
              recordedAs={one.status === 'already' || one.status === 'recorded' ? one.paymentNumber : null} />}
            {!done && one.status !== 'already' && one.status !== 'error' && heldBack(back.get(one.row - 1))
              && <label className="ui-check-tight">
                <input type="checkbox" aria-label={t('Record deposit {n} although it went back', { n: one.row })}
                  checked={released.has(one.row)} onChange={(event) => {
                    const next = new Set(released)
                    if (event.target.checked) next.add(one.row)
                    else next.delete(one.row)
                    setReleased(next)
                  }} />
                {back.get(one.row - 1)?.kind === 'returned' ? t('It did not go back; record it')
                  : t('It is not returned money; record it')}</label>}</td>
        </tr>)}</tbody>
      </table>
      </div>
      {!done && unconfirmed > 0 && <p className="inspector-hint">{t('{count} suggestions are not recorded until you confirm them.',
        { count: unconfirmed })}</p>}
      {!done && <button type="button" disabled={deposits.isPending || toRecord === 0} onClick={record}>
        {t('Record {count} deposits', { count: toRecord })}</button>}
      {refused.length > 0 && <button type="button" disabled={deposits.isPending || !refused.some((one) => anyway.has(one.row))}
        onClick={recordAnyway}>{t('Record the ticked ones too')}</button>}
    </>}
    <RememberedDepositors projectId={projectId} />
  </section>
}

/** The names remembered from earlier picks (ADR-093), each with a way to forget it. */
function RememberedDepositors({ projectId }: { projectId: string }) {
  const [open, setOpen] = useState(false)
  const { list, forget } = useDepositorMemory(projectId, open)
  const rows = list.data ?? []
  return <details aria-label={t('Remembered depositor names')} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary className="ui-click">{t('Remembered depositor names')}</summary>
    <p className="inspector-hint">{t('A customer you choose for a name is suggested next time, for you to confirm. A name used for two customers is left for you to choose.')}</p>
    {(list.isError || forget.isError) && <p role="alert">{errorMessage(list.error ?? forget.error)}</p>}
    {list.isSuccess && rows.length === 0 && <p className="inspector-hint">{t('No name is remembered yet.')}</p>}
    {rows.length > 0 && <table aria-label={t('Remembered depositor names')} data-width="full" data-align="left">
      <thead><tr><th>{t('Depositor')}</th><th>{t('Customer')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr></thead>
      <tbody>{rows.map((one) => <tr key={one.memoryId}>
        <td>{one.depositor}</td>
        <td>{one.partnerName}{!one.active && <span className="ui-aside">· {t('switched off')}</span>}</td>
        <td><button type="button" disabled={forget.isPending} aria-label={t('Forget {name} for {customer}',
          { name: one.depositor, customer: one.partnerName })} onClick={() => forget.mutate(one.memoryId)}>{t('Forget')}</button></td>
      </tr>)}</tbody>
    </table>}
  </details>
}
