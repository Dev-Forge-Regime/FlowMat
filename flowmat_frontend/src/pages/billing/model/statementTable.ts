/**
 * Finding the title row and the columns of a bank statement (docs/architecture/adr/ADR-098-bank-file-shapes.md), shared by the
 * deposit and withdrawal readers.
 *
 * A row's request id is made from what is read off it, so a file that was read before must be read the same way again: the
 * names a reader already knew are matched exactly as they were, and the looser names count only for a column none of those
 * named.
 */

/** How far down the title row is looked for, under the bank's notice lines. */
const HEADING_ROWS = 20

/** The match the readers have always used: case, spaces, `_` and `-` are ignored. */
export const squash = (header: string) => header.trim().toLowerCase().replace(/[\s_-]+/g, '')

/** Also without the unit a bank writes after a column's name, such as `입금(원)` or `잔액 [KRW]`. */
export const loose = (header: string) => squash(header.replace(/[([](원|krw|₩)[)\]]/gi, ''))

export interface FieldNames<F extends string> {
  field: F
  /** Names matched as before: by {@link squash}. */
  known: string[]
  /** Names counted only when no known one is there: by {@link loose}, and so are the known ones. */
  also: string[]
}

/** For each field the columns that hold it: in file order for known names, in the order of the names for the looser ones. */
export function findColumns<F extends string>(header: string[], fields: FieldNames<F>[]): Record<F, number[]> {
  const exact = header.map(squash)
  const plain = header.map(loose)
  const found = {} as Record<F, number[]>
  const taken = new Set<number>()
  for (const { field, known } of fields) {
    const names = new Set(known.map(squash))
    found[field] = exact.map((name, at) => (names.has(name) ? at : -1)).filter((at) => at >= 0)
    found[field].forEach((at) => taken.add(at))
  }
  for (const { field, known, also } of fields) {
    if (found[field].length > 0) continue
    for (const name of [...known, ...also]) {
      const at = plain.findIndex((one, index) => one === loose(name) && !taken.has(index))
      if (at < 0) continue
      found[field] = [at]
      taken.add(at)
      break
    }
  }
  return found
}

/**
 * The title row and what is under it. Looked for in the top rows that have something written: a row alone first, then a row
 * with the one below it, for a title of two lines ("금액" over "출금" and "입금"). Null when none has what the reader needs.
 */
export function findTitle(rows: string[][], has: (header: string[]) => boolean): { header: string[]; data: string[][] } | null {
  const written = (row: string[] | undefined) => Boolean(row?.some((cell) => cell.trim() !== ''))
  const tops = rows.map((row, at) => (written(row) ? at : -1)).filter((at) => at >= 0).slice(0, HEADING_ROWS)
  for (const at of tops) {
    if (has(rows[at])) return { header: rows[at], data: rows.slice(at + 1) }
  }
  for (const at of tops) {
    const below = rows[at + 1]
    if (!written(below)) continue
    const header = Array.from({ length: Math.max(rows[at].length, below.length) },
      (_, column) => (below[column] ?? '').trim() || (rows[at][column] ?? '').trim())
    if (has(header)) return { header, data: rows.slice(at + 2) }
  }
  return null
}

const TOTAL = /^(합계|총합계|소계|총계|총\d+건.*|total)/

/** A blank line, or a total under the list: it says so, and has no date. */
export function isNotATransaction(cells: string[], date: string): boolean {
  if (cells.every((cell) => !cell.trim())) return true
  return !/\d{4}/.test(date) && cells.some((cell) => TOTAL.test(squash(cell)))
}

/**
 * A statement with one amount column says which way the money went by a column (입금·출금) or by a minus sign. Null when the
 * row says neither, so nothing is guessed.
 */
export function directionOf(amount: string, kind: string, signed: boolean): 'in' | 'out' | null {
  if (/입금/.test(kind) && !/출금/.test(kind)) return 'in'
  if (/출금|지급/.test(kind) && !/입금/.test(kind)) return 'out'
  if (!signed) return null
  return /^\s*[-−]/.test(amount) ? 'out' : 'in'
}

/** The amount without the sign that only said which way it went; a minus where the column already says the way stays. */
export const unsigned = (amount: string) => amount.replace(/^\s*[-−+]\s*/, '')

export const isNothing = (amount: string) => !amount || /^[-−+]?[0,.\s원₩]*$/.test(amount)
