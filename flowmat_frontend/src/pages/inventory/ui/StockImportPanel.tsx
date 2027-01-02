import { useRef, useState } from 'react'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'
import { useStockImportMutation } from '../../../entities/inventory/api/useStockImportMutation'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import type { StockImportResultDto, StockImportRowDto } from '../../../shared/types/api'
import { STOCK_CSV_TEMPLATE, stockImportTitle, stockRowsFromCsv } from '../model/stockImportModel'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { t } from '../../../shared/i18n/t'

/**
 * Stock from a spreadsheet, such as opening balances (docs/domain/stock-import.md). Each line receives into the record
 * already at that item, location and LOT, or makes a new one; new LOT numbers are registered. The whole file is
 * checked first and received only when no line is wrong. A line can be left out (the wrong ones in one press), and the
 * file is then checked again without it, so the rest can still be received.
 */
export function StockImportPanel({ projectId }: { projectId: string }) {
  const importMutation = useStockImportMutation(projectId)
  const [rows, setRows] = useState<StockImportRowDto[] | null>(null)
  const [note, setNote] = useState('')
  const [checking, setChecking] = useState(false)
  const [receiving, setReceiving] = useState(false)
  const [unconfirmed, setUnconfirmed] = useState(false)
  /** Rows left out of the import, by their number from 1. */
  const [leftOut, setLeftOut] = useState<number[]>([])
  const selectionGeneration = useRef(0)
  /** A new value empties the file input and its sheet choice. */
  const [picker, setPicker] = useState(0)
  const [check, setCheck] = useState<StockImportResultDto | null>(null)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)

  async function choose(file: TableFile | undefined) {
    if (receiving) return
    const generation = ++selectionGeneration.current
    setRows(null)
    setCheck(null)
    setLeftOut([])
    setMessage(null)
    setChecking(Boolean(file))
    setUnconfirmed(false)
    if (!file) return
    try {
      let text: string
      try {
        text = await file.text()
      } catch {
        if (generation === selectionGeneration.current) {
          setMessage({ error: true, text: 'The stock file could not be read. Choose the file again.' })
        }
        return
      }
      if (generation !== selectionGeneration.current) return
      const parsed = stockRowsFromCsv(text)
      if (!parsed.ok) {
        setMessage({ error: true, text: parsed.error })
        return
      }
      setRows(parsed.rows)
      try {
        const result = await importMutation.mutateAsync({ rows: parsed.rows, dryRun: true })
        if (generation === selectionGeneration.current) setCheck(result)
      } catch (error) {
        if (generation === selectionGeneration.current) {
          setMessage({ error: true, text: errorMessage(error, 'The file could not be checked.') })
        }
      }
    } finally {
      if (generation === selectionGeneration.current) setChecking(false)
    }
  }

  /** Checks the same file again with these rows left out; the earlier check stays until the new one answers. */
  async function leaveOut(next: number[]) {
    if (!rows || checking || receiving || unconfirmed) return
    const generation = ++selectionGeneration.current
    const chosen = [...new Set(next)].sort((a, b) => a - b)
    const previous = leftOut
    // The tick moves at once; what each line would do follows when the check answers.
    setLeftOut(chosen)
    setChecking(true)
    setMessage(null)
    try {
      const result = await importMutation.mutateAsync({ rows, dryRun: true, skipRows: chosen })
      if (generation === selectionGeneration.current) setCheck(result)
    } catch (error) {
      if (generation === selectionGeneration.current) {
        // The shown check is still the one for the earlier choice.
        setLeftOut(previous)
        setMessage({ error: true, text: errorMessage(error, 'The file could not be checked.') })
      }
    } finally {
      if (generation === selectionGeneration.current) setChecking(false)
    }
  }

  async function receive() {
    if (!rows || !check || check.errors > 0 || checking || receiving || unconfirmed) return
    setReceiving(true)
    setMessage(null)
    try {
      const result = await importMutation.mutateAsync({ rows, dryRun: false, note: note.trim() || undefined, skipRows: leftOut })
      if (result.applied) {
        setRows(null)
        setCheck(null)
        setLeftOut([])
        const lots = result.newLots ? `, ${result.newLots} new LOT${result.newLots === 1 ? '' : 's'}` : ''
        const without = result.skipped > 0 ? `, ${result.skipped} line${result.skipped === 1 ? '' : 's'} left out` : ''
        setMessage({
          error: false,
          text: `Received: ${result.created} new record${result.created === 1 ? '' : 's'}, ${result.received} into existing ones${lots}${without}.`,
        })
      } else {
        setCheck(result)
      }
    } catch (error) {
      const status = errorStatus(error)
      setUnconfirmed(status === null || status >= 500)
      setMessage({ error: true, text: errorMessage(error, 'The receipt could not be confirmed.') })
    } finally {
      setReceiving(false)
    }
  }

  function template() {
    const url = URL.createObjectURL(new Blob([STOCK_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'stock-import-template.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  const lines = check ? check.created + check.received : 0
  const wrong = check ? check.rows.filter((row) => row.action === 'error').map((row) => row.row) : []
  // Leaving out every line is refused by the server, so the last line that is still in cannot be taken out.
  const lastIn = rows ? rows.length - leftOut.length <= 1 : true

  return (
    <details aria-busy={checking || receiving} aria-label={stockImportTitle()} className="ui-form--spaced ui-small">
      <summary className="ui-click">{stockImportTitle()}</summary>
      <div className="ui-grid ui-follow">
        <p className="inspector-hint ui-flush">
          {t('Columns item_code, location, lot_no, quantity, expiry_date (yyyy-mm-dd, for a new LOT). Each line receives into the record already at that place and LOT, or makes a new one.')}{' '}
          <button type="button" onClick={template} data-act="end">
            {t('Template')}
          </button>
        </p>
        <div className="ui-wrap-row">
          <TableFileInput key={picker} label={t('Import stock file')} disabled={receiving || unconfirmed}
            accepts={(csv) => stockRowsFromCsv(csv).ok} onFile={(file) => void choose(file)} />
          <input value={note} disabled={receiving || unconfirmed} onChange={(e) => setNote(e.target.value)} placeholder={t('note, e.g. opening balance')} aria-label={t('Import note')} />
        </div>
        {checking && <p role="status" className="ui-flush">{t('Reading and checking stock file...')}</p>}
        {message && (
          <p role={message.error ? 'alert' : 'status'} className="ui-flush" style={{ color: message.error ? 'var(--danger)' : 'var(--success)' }}>
            {message.text}
          </p>
        )}
        {unconfirmed && (
          <p role="status" className="ui-flush">
            {t('The receipt result is unconfirmed. Check stock history before cancelling or receiving this file again; another submission can receive it twice.')}
          </p>
        )}
        {rows && check && (
          <div aria-label={t('Stock import check')} className="ui-preview">
            <p className="ui-mb4">
              {t(check.created === 1 ? '{count} new record' : '{count} new records', { count: check.created })}, {t('{count} into existing ones', { count: check.received })}
              {check.newLots > 0 && `, ${t(check.newLots === 1 ? '{count} new LOT' : '{count} new LOTs', { count: check.newLots })}`}
              {check.errors > 0 && <strong className="ui-danger">, {t('{count} with problems', { count: check.errors })}</strong>}
              {check.skipped > 0 && <span>, {t('{count} left out', { count: check.skipped })}</span>}
            </p>
            <table data-width="full" data-size="caption">
              <tbody>
                {check.rows.map((row) => (
                  <tr key={row.row} className="ui-row" style={{ opacity: row.action === 'skipped' ? 0.6 : 1 }}>
                    <td className="ui-cell--snug ui-cell--shrink">
                      <input
                        type="checkbox"
                        aria-label={t('Import line {row}', { row: row.row + 1 })}
                        title={t('Untick to leave this line out of the import')}
                        checked={!leftOut.includes(row.row)}
                        disabled={checking || receiving || unconfirmed || (!leftOut.includes(row.row) && lastIn)}
                        onChange={(e) => void leaveOut(e.target.checked
                          ? leftOut.filter((one) => one !== row.row)
                          : [...leftOut, row.row])}
                      />
                    </td>
                    <td className="ui-cell--snug ui-nowrap-text ui-meta--faint">{t('line {n}', { n: row.row + 1 })}</td>
                    <td className="ui-cell--snug">
                      <code>{row.itemCode ?? '-'}</code>
                    </td>
                    <td className="ui-cell--snug" style={{ color: row.action === 'error' ? 'var(--danger)' : undefined, fontWeight: row.action === 'error' ? 600 : 400 }}>
                      {row.action === 'skipped' ? t('left out') : row.action}
                    </td>
                    <td className="ui-cell--snug">{translateServerMessage(row.message ?? '')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="ui-flex-row ui-follow--snug">
              <button type="button" disabled={check.errors > 0 || checking || receiving || unconfirmed} onClick={() => void receive()}>
                {t(lines === 1 ? 'Receive {count} line' : 'Receive {count} lines', { count: lines })}
              </button>
              {check.errors > 0 && (
                <button type="button" disabled={checking || receiving || unconfirmed || wrong.length >= rows.length - leftOut.length}
                  onClick={() => void leaveOut([...leftOut, ...wrong])}>
                  {t(wrong.length === 1 ? 'Leave out the {count} line with problems' : 'Leave out the {count} lines with problems', { count: wrong.length })}
                </button>
              )}

            </div>
          </div>
        )}
        {(checking || rows) && (
          <button type="button" disabled={receiving} data-tone="ghost" data-align="start" onClick={() => { setPicker((n) => n + 1); void choose(undefined) }}>
            {t('Cancel')}
          </button>
        )}
      </div>
    </details>
  )
}
