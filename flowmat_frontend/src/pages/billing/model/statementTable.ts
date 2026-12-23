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
  /**
   * Only the known names, matched as before: for a column a file can be read without, where finding one now would change how
   * a file read before is read.
   */
  onlyKnown?: boolean
}

/**
 * For each field the columns that hold it. Known names as each reader always took them: the deposits' every matching column in
 * file order, the withdrawals' the first column of each name in the order of the names.
 */
export function findColumns<F extends string>(header: string[], fields: FieldNames<F>[], order: 'file' | 'names'): Record<F, number[]> {
  const exact = header.map(squash)
  const plain = header.map(loose)
  const found = {} as Record<F, number[]>
  const taken = new Set<number>()
  for (const { field, known } of fields) {
    const names = known.map(squash)
    found[field] = order === 'file' ? exact.map((name, at) => (names.includes(name) ? at : -1)).filter((at) => at >= 0)
      : [...new Set(names.map((name) => exact.indexOf(name)).filter((at) => at >= 0))]
    found[field].forEach((at) => taken.add(at))
  }
  for (const { field, known, also, onlyKnown } of fields) {
    if (onlyKnown || found[field].length > 0) continue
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

/** A cancelled, corrected or returned entry: which way its money went is not for a reader to work out. */
const UNDONE = /취소|정정|반환|반려/

/**
 * A statement with one amount column says which way the money went by a column (입금·출금) or by a minus sign. `way` is null
 * when the row says neither, so nothing is guessed; `said` is true when the column said it; `undone` marks a cancellation or
 * correction, whose amount is not to be taken.
 */
export function directionOf(amount: string, kind: string, signed: boolean):
  { way: 'in' | 'out' | null; said: boolean; undone: boolean } {
  const undone = UNDONE.test(kind)
  if (/입금/.test(kind) && !/출금/.test(kind)) return { way: 'in', said: true, undone }
  if (/출금|지급/.test(kind) && !/입금/.test(kind)) return { way: 'out', said: true, undone }
  // A cancellation turns the money round, so its sign alone says nothing: the row is shown on both sides.
  return { way: signed && !undone ? (isMinus(amount) ? 'out' : 'in') : null, said: false, undone }
}

export const isMinus = (amount: string) => /^\s*[-−]/.test(amount)

/** The amount without the sign that only said which way it went. */
export const unsigned = (amount: string) => amount.replace(/^\s*[-−+]\s*/, '')

/** An amount the server will say it cannot read, so that a person looks at the row. */
export const unread = (amount: string) => `? ${amount}`

export const isNothing = (amount: string) => !amount || /^[-−+]?[0,.\s원₩]*$/.test(amount)
