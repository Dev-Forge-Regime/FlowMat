import { useRef, useState } from 'react'
import { useValueSheetMutation, type SheetResultDto, type ValueSheet } from '../../../entities/sales/api/useValueSheets'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'
import {
  looked, sheetFieldText, sheetOutcomeText, sheetProblem, sheetShown, valueRowsFromCsv, valueSheetCsv, type SheetRow,
} from '../model/valueSheetModel'
import './sales.css'

/**
 * Values to and from a spreadsheet (docs/architecture/adr/ADR-127-price-sheets.md): the file is looked at first, each line with what
 * is there now beside what it makes of it, and what was looked at is then saved. Lines that cannot be saved stop no other.
 */
export function ValueSheetPanel({ projectId, sheet, title, onExport }: {
  projectId: string
  sheet: ValueSheet
  /** What is in the sheet, for the region's and the file input's names. */
  title: string
  /** Every value there is, by the sheet's own fields. */
  onExport: () => Promise<Record<string, string | number | null | undefined>[]>
}) {
  const look = useValueSheetMutation(projectId, sheet)
  const save = useValueSheetMutation(projectId, sheet)
  const [file, setFile] = useState<{ name: string; rows: SheetRow[]; ignored: string[] } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const reading = useRef(0)

  async function choose(chosen: TableFile | undefined) {
    const mine = ++reading.current
    setFile(null)
    setProblem(null)
    look.reset()
    save.reset()
    if (!chosen) return
    let text: string
    try {
      text = await chosen.text()
    } catch {
      if (mine === reading.current) setProblem(t('The file could not be read. Choose it again.'))
      return
    }
    if (mine !== reading.current) return
    const read = valueRowsFromCsv(sheet, text)
    if (!read.ok) return setProblem(sheetProblem(read, sheet))
    setFile({ name: chosen.name, rows: read.rows, ignored: read.ignored })
    lookAt(read.rows)
  }

  // The line under the names is line 2 of the file.
  const lookAt = (rows: SheetRow[]) => look.mutate({ dryRun: true, rows: rows.map((row, at) => ({ ...row, line: at + 2 })) })

  async function download() {
    setExporting(true)
    setProblem(null)
    try {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([valueSheetCsv(sheet, await onExport())], { type: 'text/csv;charset=utf-8' }))
      link.download = `${sheet}-${localToday(new Date())}.csv`
      link.click()
      URL.revokeObjectURL(link.href)
    } catch (failure) {
      setProblem(errorMessage(failure))
    } finally {
      setExporting(false)
    }
  }

  const told = look.data
  const count = told ? told.added + told.changed : 0
  return <section aria-label={title} className="value-sheet ui-stack--snug">
    <div className="value-sheet__bar">
      <button type="button" disabled={exporting} onClick={() => void download()}>{t('Export CSV')}</button>
      <TableFileInput caption={<span>{t('Import Excel or CSV')}</span>} label={t('Import file: {title}', { title })} disabled={save.isPending}
        accepts={(csv) => valueRowsFromCsv(sheet, csv).ok} onFile={(chosen) => void choose(chosen)} />
    </div>
    <p className="inspector-hint ui-flush">{t('A blank cell leaves the value as it is, and what is not in the sheet stays. To remove a value, remove it on the screen.')}
      {sheet === 'supplier-items' && ` ${t('When the supplier changes, a blank code or price is left empty, as the old one was the other supplier\'s.')}`}</p>
    {problem && <p role="alert" className="ui-flush">{problem}</p>}
    {look.isPending && <p role="status" className="ui-flush">{t('Reading and checking the file...')}</p>}
    {look.isError && <p role="alert" className="ui-flush">{errorMessage(look.error)}</p>}
    {file && told && !save.data && <>
      {file.ignored.length > 0 && <p className="inspector-hint ui-flush">{t('ignored columns: {columns}', { columns: file.ignored.join(', ') })}</p>}
      <p role="status" className="ui-flush"><strong>{file.name}</strong>: {t('{added} new, {changed} to change, {same} the same, {refused} cannot be saved.',
        { added: told.added, changed: told.changed, same: told.same, refused: told.refused })}</p>
      <Rows told={told} />
      <button type="button" data-align="start" disabled={count === 0 || save.isPending}
        onClick={() => save.mutate({ dryRun: false, rows: looked(file.rows, told) })}>
        {count === 0 ? t('Nothing to save') : t('Save {count} changes', { count })}</button>
    </>}
    {save.isError && <p role="alert" className="ui-flush">{errorMessage(save.error)} {t('Some may have been saved. Saving again changes nothing twice.')}</p>}
    {file && save.data && <>
      <p role="status" className="ui-flush"><strong>{file.name}</strong>: {t('{added} added, {changed} changed, {same} already so, {refused} not saved.',
        { added: save.data.added, changed: save.data.changed, same: save.data.same, refused: save.data.refused })}</p>
      <Rows told={save.data} />
      {save.data.refused > 0 && <button type="button" data-align="start" onClick={() => { save.reset(); lookAt(file.rows) }}>{t('Look at the sheet again')}</button>}
    </>}
  </section>
}

function Rows({ told }: { told: SheetResultDto }) {
  const rows = sheetShown(told.rows)
  if (rows.length === 0) return null
  return <div className="ui-scroll-x" role="group" aria-label={t('Lines of the sheet')} tabIndex={0}>
    <table aria-label={t('Lines of the sheet')} data-width="full" data-align="left">
      <thead><tr><th>{t('Line')}</th><th>{t('Outcome')}</th><th>{t('Partner')}</th><th>{t('Item')}</th><th>{t('Now → in the sheet')}</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.line}>
        <td>{row.line}</td>
        <td>{sheetOutcomeText(row.outcome, told.dryRun)}{row.message && <div className="ui-warning">{translateServerMessage(row.message)}</div>}</td>
        <td>{row.partnerName ?? '—'}</td><td>{row.itemCode ? `${row.itemCode} · ${row.itemName ?? ''}` : '—'}</td>
        <td>{row.changes.map((one) => <div key={one.field}>{sheetFieldText(one.field)}: {row.outcome === 'added' ? '' : `${shown(one.field, one.now)} → `}
          <strong>{shown(one.field, one.next)}</strong></div>)}</td>
      </tr>)}</tbody>
    </table>
  </div>
}

function shown(field: string, value: string | null): string {
  if (value === null) return '—'
  return field === 'unitPrice' ? Number(value).toLocaleString('en-US', { maximumFractionDigits: 4 }) : value
}
