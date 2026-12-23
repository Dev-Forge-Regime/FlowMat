import { useEffect, useRef, useState, type ReactNode } from 'react'
import { t } from '../i18n/t'
import { htmlTableRows } from '../lib/htmlTable'
import { readText, TextEncodingError } from '../lib/textFile'
import { XLSX_LIMITS, XlsxError } from '../lib/xlsx/errors'
import { sheetCsv } from '../lib/xlsx/tableCsv'
import { openWorkbook, sniff, type Workbook } from '../lib/xlsx/workbook'

/** What an import screen reads: a chosen CSV file's text, or a workbook's sheet as CSV text. */
export type TableFile = Pick<File, 'name' | 'text'>

const ACCEPT = '.csv,text/csv,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,.xlsm,.xls'
const SPREADSHEET = /\.(xlsx|xlsm|xls)$/i

function problemText(error: unknown): string {
  if (!(error instanceof XlsxError)) return t('The spreadsheet could not be read. Save it again as .xlsx and choose it.')
  switch (error.problem) {
    case 'oldOrEncrypted':
      return t('This file is password-protected or in the old .xls format. Remove the password, save it as .xlsx and choose it again.')
    case 'htmlTable':
      return t('This .xls file is a web page, not a workbook. Open it in Excel, save it as .xlsx and choose it again.')
    case 'tooLarge':
      return t('The file is too large to read. Split it into smaller files.')
    case 'tooManyRows':
      return t('The sheet has values past row {rows} or column {columns}. Remove them or split the file.',
        { rows: XLSX_LIMITS.rows, columns: XLSX_LIMITS.columns })
    case 'tooManyCells':
      return t('The sheet has too many cells to read. Split it into smaller files.')
    case 'formulaWithoutValue':
      return t('Cell {cell} holds a formula with no saved result. Open the file in Excel, save it and choose it again.',
        { cell: error.cell ?? '' })
    default:
      return t('The spreadsheet could not be read. Save it again as .xlsx and choose it.')
  }
}

/**
 * The file input of the CSV import screens, which also takes .xlsx (docs/architecture/adr/ADR-091-xlsx-import.md). A CSV file's
 * text is read when the screen asks, in UTF-8 or else CP949 or UTF-16. A workbook is read here and the chosen sheet is handed on as CSV text, so the screen reads, checks
 * and saves it as it does a CSV. {@code accepts} says whether the screen's reader takes a text, to find the title row.
 */
export function TableFileInput({ label, caption, className, size, disabled, webTables, accepts, onFile }: {
  label?: string
  caption?: ReactNode
  className?: string
  /** The input's data-size. */
  size?: 'file'
  disabled?: boolean
  /** Also read a `.xls` that is a web page with a table, as bank statements come (ADR-098). */
  webTables?: boolean
  accepts: (csv: string) => boolean
  onFile: (file: TableFile | undefined) => void
}) {
  const [book, setBook] = useState<{ name: string; workbook: Workbook; sheet: number } | null>(null)
  const [skipped, setSkipped] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  const generation = useRef(0)
  // The screen's latest handler: reading a workbook outlives the render that chose it.
  const handler = useRef({ onFile, accepts })
  useEffect(() => {
    handler.current = { onFile, accepts }
  })

  async function show(name: string, workbook: Workbook, sheet: number, mine: number) {
    setBook({ name, workbook, sheet })
    setSkipped(0)
    setProblem(null)
    try {
      const read = sheetCsv(await workbook.sheets[sheet].rows(), handler.current.accepts)
      if (mine !== generation.current) return
      setSkipped(read.skipped)
      const title = workbook.sheets.length > 1 ? `${name} · ${workbook.sheets[sheet].name}` : name
      handler.current.onFile({ name: title, text: async () => read.csv })
    } catch (error) {
      if (mine === generation.current) setProblem(problemText(error))
    }
  }

  function asText(chosen: File, mine: number): TableFile {
    return {
      name: chosen.name,
      text: async () => {
        try {
          return await readText(chosen)
        } catch (error) {
          if (error instanceof TextEncodingError && mine === generation.current) {
            // Takes the file off the screen, so this is the one message about it.
            handler.current.onFile(undefined)
            setProblem(t('The letters in this file cannot be read. Save it from Excel as "CSV UTF-8" or .xlsx and choose it again.'))
          }
          throw error
        }
      },
    }
  }

  async function choose(chosen: File | undefined) {
    const mine = ++generation.current
    setBook(null)
    setSkipped(0)
    setProblem(null)
    if (!chosen || !SPREADSHEET.test(chosen.name)) {
      handler.current.onFile(chosen && asText(chosen, mine))
      return
    }
    // Takes the earlier file off the screen while this one is read.
    handler.current.onFile(undefined)
    try {
      if (chosen.size > XLSX_LIMITS.fileBytes) throw new XlsxError('tooLarge')
      const bytes = new Uint8Array(await chosen.arrayBuffer())
      if (mine !== generation.current) return
      // Text saved under a spreadsheet's name is read as the CSV reader reads it.
      if (sniff(bytes) === 'other') {
        handler.current.onFile(asText(chosen, mine))
        return
      }
      if (webTables && sniff(bytes) === 'html') {
        const rows = htmlTableRows(bytes)
        const read = sheetCsv(rows, handler.current.accepts)
        handler.current.onFile({ name: chosen.name, text: async () => read.csv })
        return
      }
      const workbook = await openWorkbook(bytes)
      if (mine !== generation.current) return
      const visible = workbook.sheets.findIndex((sheet) => !sheet.hidden)
      await show(chosen.name, workbook, Math.max(visible, 0), mine)
    } catch (error) {
      if (mine === generation.current) setProblem(problemText(error))
    }
  }

  return (
    <>
      <label className={className}>
        {caption}
        <input type="file" accept={ACCEPT} aria-label={label} data-size={size} disabled={disabled} onChange={(event) => {
          const chosen = event.target.files?.[0]
          event.target.value = ''
          void choose(chosen)
        }} />
      </label>
      {book && book.workbook.sheets.length > 1 && (
        <label className="ui-inline-flex">
          <span>{t('Sheet')}</span>
          <select value={book.sheet} disabled={disabled} onChange={(event) => {
            const mine = ++generation.current
            handler.current.onFile(undefined)
            void show(book.name, book.workbook, Number(event.target.value), mine)
          }}>
            {book.workbook.sheets.map((sheet, index) => (
              <option key={sheet.name} value={index}>{sheet.hidden ? t('{sheet} (hidden)', { sheet: sheet.name }) : sheet.name}</option>
            ))}
          </select>
        </label>
      )}
      {book && <span className="inspector-hint">{t('Zeros in front of a number cell are not in the file; keep codes and business numbers in text cells.')}</span>}
      {book && skipped > 0 && (
        <span role="status" className="inspector-hint">
          {t('The title row is read from {count} rows down; line numbers below count from it.', { count: skipped })}
        </span>
      )}
      {problem && <span role="alert" className="ui-danger">{problem}</span>}
    </>
  )
}
