/** A sheet's rows as the CSV text the import screens already read, so their columns and checks stay the same (ADR-091). */
export function tableCsv(rows: string[][]): string {
  return rows
    .map((row) => row.map((cell) => (/[",\r\n]|^\s|\s$/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(','))
    .join('\r\n')
}

/** How far down a title row is looked for, under a bank's or a program's heading lines. */
const HEADING_ROWS = 20

/**
 * The CSV of a sheet from its title row: the first of the top rows the screen's reader takes as one. Each is tried with a
 * made-up line under it, so a title row with nothing to import below is still found and the reader says that. {@code skipped}
 * counts the rows left above; with none found the whole sheet is given, so the reader says what is missing.
 */
export function sheetCsv(rows: string[][], accepts: (csv: string) => boolean): { csv: string; skipped: number } {
  const written = (row: string[]) => row.some((cell) => cell.trim() !== '')
  const first = rows.findIndex(written)
  if (first >= 0) {
    for (let at = first; at < Math.min(rows.length, first + HEADING_ROWS); at++) {
      // The reader skips blank lines, so a blank row would pass for the title row below it.
      if (!written(rows[at])) continue
      if (accepts(tableCsv([rows[at], rows[at].map(() => '1')]))) return { csv: tableCsv(rows.slice(at)), skipped: at - first }
    }
  }
  return { csv: tableCsv(rows), skipped: 0 }
}
