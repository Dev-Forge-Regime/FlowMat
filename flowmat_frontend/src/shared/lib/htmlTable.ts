/**
 * The table of a `.xls` download that is a web page (docs/architecture/adr/ADR-098-bank-file-shapes.md), as several Korean
 * banks write them. It is parsed by the browser into a document that is never shown: no script runs and nothing is loaded.
 */
import { decodeText } from './textFile'
import { XLSX_LIMITS, XlsxError } from './xlsx/errors'

/** The text in the encoding the page names, else as a CSV file's would be read. */
function pageText(bytes: Uint8Array): string {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 2048))
  const named = /charset\s*=\s*["']?([\w-]+)/i.exec(head)?.[1]
  if (named) {
    try {
      return new TextDecoder(named, { fatal: true }).decode(bytes)
    } catch {
      // The name is unknown or wrong for these bytes.
    }
  }
  return decodeText(bytes)
}

/** The rows of the page's longest table, a merged cell's text in its first place and the rest of it empty. */
export function htmlTableRows(bytes: Uint8Array): string[][] {
  const page = new DOMParser().parseFromString(pageText(bytes), 'text/html')
  // The parser gives a row to cells written without one, which some banks do.
  const longest = [...page.querySelectorAll('table')].sort((a, b) => b.rows.length - a.rows.length)[0]
  if (!longest) throw new XlsxError('htmlTable')
  if (longest.rows.length > XLSX_LIMITS.rows) throw new XlsxError('tooManyRows')
  const rows: string[][] = []
  /** Columns still covered by a cell from a row above. */
  const covered: number[] = []
  for (const line of longest.rows) {
    const cells: string[] = []
    let at = 0
    const skip = () => {
      while (covered[at] > 0) {
        covered[at]--
        cells[at++] = ''
      }
    }
    for (const cell of line.cells) {
      skip()
      const width = Math.min(Math.max(cell.colSpan, 1), XLSX_LIMITS.columns)
      const value = (cell.textContent ?? '').replace(/\s+/g, ' ').trim()
      for (let column = 0; column < width; column++) {
        if (cell.rowSpan > 1) covered[at] = cell.rowSpan - 1
        cells[at++] = column === 0 ? value : ''
      }
      if (at > XLSX_LIMITS.columns) throw new XlsxError('tooManyRows')
    }
    skip()
    rows.push(cells)
  }
  return rows
}
