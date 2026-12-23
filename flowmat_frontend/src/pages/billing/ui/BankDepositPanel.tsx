import { useRef, useState } from 'react'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import {
  useBankDepositImport, type BankDepositImportDto, type BankDepositRowInput, type BankDepositStatus,
} from '../../../entities/billing/api/useBankDeposits'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'
import { won } from '../model/billingModel'
import { depositRowsFromCsv } from '../model/bankDepositModel'

function statusText(status: BankDepositStatus): string {
  switch (status) {
    case 'match': return t('matched')
    case 'ambiguous': return t('choose')
    case 'unmatched': return t('no match')
    case 'error': return t('problem')
    case 'recorded': return t('recorded')
    case 'already': return t('already recorded')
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
  const [fileError, setFileError] = useState<string | null>(null)
  const [done, setDone] = useState<BankDepositImportDto | null>(null)
  /** The latest file chosen; a slower read of an earlier one says nothing. */
  const chosen = useRef(0)
  const active = customers.filter((one) => one.active)
  const shown = done ?? checked
  const toRecord = checked?.rows.filter((one) => one.status !== 'error' && one.status !== 'already' && choices[one.row]).length ?? 0

  async function read(file: TableFile | undefined) {
    const mine = ++chosen.current
    setChecked(null)
    setDone(null)
    setChoices({})
    setFileError(null)
    if (!file) return
    let text: string
    try {
      text = await file.text()
    } catch {
      if (mine === chosen.current) setFileError(t('The file could not be read. Choose it again.'))
      return
    }
    if (mine !== chosen.current) return
    const parsed = depositRowsFromCsv(text)
    if (!parsed.ok) {
      setFileError(parsed.error === 'noColumns' ? t('The file needs date, deposit amount and depositor columns.')
        : parsed.error === 'noRows' ? t('The file has no deposits.') : t('The file is not one that can be read.'))
      return
    }
    setRows(parsed.rows)
    deposits.mutate({ rows: parsed.rows, dryRun: true }, {
      onSuccess: (result) => {
        setChecked(result)
        setChoices(Object.fromEntries(result.rows.filter((one) => one.partnerId).map((one) => [one.row, one.partnerId as string])))
      },
    })
  }

  function record() {
    const chosen = rows.map((row, index) => ({ ...row, partnerId: choices[index + 1] ?? null }))
    deposits.mutate({ rows: chosen, dryRun: false }, { onSuccess: setDone })
  }

  return <section aria-label={t('Bank deposits')} className="ui-grid">
    <h2 className="ui-flush">{t('Bank deposits')}</h2>
    <p className="inspector-hint">{t('Choose a bank statement, as Excel (.xlsx) or CSV. Each deposit is matched to a customer by the depositor; check them, then record. It pays the invoices that fall due first.')}</p>
    <TableFileInput caption={t('Bank statement file')} accepts={(csv) => depositRowsFromCsv(csv).ok}
      onFile={(file) => void read(file)} />
    {fileError && <p role="alert">{fileError}</p>}
    {deposits.isError && <p role="alert">{errorMessage(deposits.error)}</p>}
    {deposits.isPending && <p>{t('Reading the deposits...')}</p>}
    {shown && <>
      <p role="status">{done
        ? t('Recorded {recorded}; {already} were recorded before; {unmatched} left without a customer.',
          { recorded: done.recorded, already: done.already, unmatched: done.unmatched })
        : t('{matched} matched, {unmatched} need a customer, {errors} with problems.',
          { matched: shown.matched, unmatched: shown.unmatched, errors: shown.errors })}</p>
      <table aria-label={t('Deposits')} data-width="full" data-align="left">
        <thead><tr><th>#</th><th>{t('Received on')}</th><th>{t('Amount')}</th><th>{t('Depositor')}</th><th>{t('Customer')}</th><th>{t('Status')}</th></tr></thead>
        <tbody>{shown.rows.map((one) => <tr key={one.row}>
          <td>{one.row}</td>
          <td>{one.receivedOn ?? '—'}</td>
          <td>{one.amount == null ? '—' : won(one.amount)}</td>
          <td>{one.depositor ?? '—'}</td>
          <td>{done || one.status === 'error' || one.status === 'already' ? (one.partnerName ?? '—')
            : <select aria-label={t('Customer of deposit {n}', { n: one.row })} value={choices[one.row] ?? ''}
              onChange={(event) => setChoices({ ...choices, [one.row]: event.target.value })}>
              <option value="">{t('Choose a customer')}</option>
              {[...one.candidates.map((c) => c.partnerId), ...active.map((c) => c.partnerId)]
                .filter((id, at, all) => all.indexOf(id) === at)
                .map((id) => <option key={id} value={id}>{active.find((c) => c.partnerId === id)?.partnerName
                  ?? one.candidates.find((c) => c.partnerId === id)?.partnerName}</option>)}
            </select>}</td>
          <td title={one.message ?? undefined}>{statusText(one.status)}{one.paymentNumber ? ` · ${one.paymentNumber}` : ''}</td>
        </tr>)}</tbody>
      </table>
      {!done && <button type="button" disabled={deposits.isPending || toRecord === 0} onClick={record}>
        {t('Record {count} deposits', { count: toRecord })}</button>}
    </>}
  </section>
}
