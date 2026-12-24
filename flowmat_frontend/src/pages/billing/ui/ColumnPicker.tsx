import { useState } from 'react'
import { t } from '../../../shared/i18n/t'
import { fits, HEADER_CHOICES, MINUS_IS_OUT, written, type Picked, type StatementSide } from '../model/columnChoice'

/**
 * Picking the columns of a bank statement whose title row could not be read (ADR-098 decision 6): the title row first, then
 * which column is which, with the rows under it to look at.
 */
export function ColumnPicker({ side, rows, onPick }: { side: StatementSide; rows: string[][]; onPick: (picked: Picked) => void }) {
  const titles = rows.slice(0, HEADER_CHOICES).map((row, at) => ({ row, at })).filter(({ row }) => written(row))
  const [header, setHeader] = useState(() => titles[0]?.at ?? 0)
  const [chosen, setChosen] = useState({ date: -1, amount: -1, name: -1, memo: -1, kind: -1 })
  const [wrong, setWrong] = useState(false)
  const title = rows[header] ?? []
  const width = Math.max(...rows.slice(header, header + 4).map((row) => row.length), 0)
  const columns = Array.from({ length: width }, (_, at) => at)
  const label = (at: number) => `${at + 1}. ${(title[at] ?? '').trim()}`
  const select = (field: keyof typeof chosen, text: string, optional = false, sign = false) => <label>{text}
    <select value={chosen[field]} onChange={(event) => { setWrong(false); setChosen({ ...chosen, [field]: Number(event.target.value) }) }}>
      <option value={-1}>{optional ? t('None') : t('Choose a column')}</option>
      {sign && <option value={MINUS_IS_OUT}>{t('A minus sign is money out')}</option>}
      {columns.map((at) => <option key={at} value={at}>{label(at)}</option>)}
    </select></label>
  const ready = chosen.date >= 0 && chosen.amount >= 0 && chosen.name >= 0

  return <fieldset aria-label={t('Choose the columns')} className="ui-stack--close billing-panel">
    <legend>{t('Choose the columns')}</legend>
    <label>{t('Title row')}<select value={header} onChange={(event) => {
      setHeader(Number(event.target.value))
      setChosen({ date: -1, amount: -1, name: -1, memo: -1, kind: -1 })
      setWrong(false)
    }}>
      {titles.map(({ row, at }) => <option key={at} value={at}>
        {`${at + 1}. ${row.filter((cell) => cell.trim()).join(' · ').slice(0, 60)}`}</option>)}
    </select></label>
    <div className="ui-scroller">
      <table aria-label={t('First rows of the file')} data-width="full" data-align="left">
        <thead><tr>{columns.map((at) => <th key={at}>{label(at)}</th>)}</tr></thead>
        <tbody>{rows.slice(header + 1, header + 4).map((row, line) => <tr key={line}>
          {columns.map((at) => <td key={at}>{row[at] ?? ''}</td>)}</tr>)}</tbody>
      </table>
    </div>
    {select('date', t('Date column'))}
    {select('amount', side === 'deposit' ? t('Deposit amount column') : t('Withdrawal amount column'))}
    {select('name', side === 'deposit' ? t('Depositor column') : t('Payee column'))}
    {select('memo', t('Memo column'), true)}
    {select('kind', t('Column saying money in or out'), true, true)}
    <p className="inspector-hint ui-flush">{t('If one amount column holds money both in and out, choose what says which. Otherwise a minus amount is shown as one that cannot be read.')}</p>
    {wrong && <p role="alert">{t('Those columns hold no dates and amounts.')}</p>}
    <button type="button" data-align="start" disabled={!ready} onClick={() => {
      const picked = { header, columns: chosen }
      if (fits(rows, picked)) onPick(picked)
      else setWrong(true)
    }}>{t('Read with these columns')}</button>
  </fieldset>
}
