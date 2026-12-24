/**
 * Money that went and came back in one statement (docs/architecture/adr/ADR-100-bank-reversals.md): a line and one of the same
 * amount the other way, under the same name or memo, soon after. Only suggested: a person can record the line all the same.
 */

/** A line of a statement, as the file has it. */
export interface StatementLine {
  date: string
  amount: string
  name: string
  memo: string
}

/** How long after a line its return is still taken to be one. */
export const RETURN_DAYS = 7

export type Reversal =
  /** One line takes this one back, and it takes back no other. */
  | { kind: 'returned'; date: string }
  /** Lines the other way could be it, but which is not for a reader to say. */
  | { kind: 'unsure'; why: 'many' | 'far'; date: string }

const COMPANY_MARKS = /\(주\)|㈜|주식회사|\(유\)|유한회사|\(사\)|사단법인/g
const plain = (text: string) => text.normalize('NFKC').replace(COMPANY_MARKS, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

function sameName(one: StatementLine, other: StatementLine): boolean {
  const a = plain(one.name)
  const b = plain(other.name)
  if (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a))) return true
  return plain(one.memo).length >= 4 && plain(one.memo) === plain(other.memo)
}

/** A line that itself takes money back: written with a minus, or as an amount the reader left unread. */
export const takesBack = (line: StatementLine) => /^\s*(\?\s*)?[-−]/.test(line.amount) || /^\s*\?/.test(line.amount)

const number = (amount: string) => Number(amount.replace(/[^\d.]/g, ''))

function day(date: string): number | null {
  const found = /(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})/.exec(date)
  return found ? Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3])) / 86_400_000 : null
}

/**
 * By index into {@code lines}: what was found about each line that money may have come back from. {@code others} are the
 * file's lines the other way; a line of {@code lines} written as taking back counts among them.
 */
export function reversals(lines: StatementLine[], others: StatementLine[]): Map<number, Reversal> {
  const back = [...lines.filter(takesBack), ...others]
  /** For each line, the lines that could take it back, and how many days after it each came. */
  const could = lines.map((line) => {
    const on = day(line.date)
    if (takesBack(line) || on == null || !number(line.amount)) return []
    return back.flatMap((other, at) => {
      const after = (day(other.date) ?? Number.NaN) - on
      return number(other.amount) === number(line.amount) && after >= 0 && sameName(line, other) ? [{ at, after }] : []
    })
  })
  const claims = new Map<number, number>()
  could.forEach((all) => all.filter((one) => one.after <= RETURN_DAYS)
    .forEach((one) => claims.set(one.at, (claims.get(one.at) ?? 0) + 1)))
  const found = new Map<number, Reversal>()
  could.forEach((all, line) => {
    if (all.length === 0) return
    const near = all.filter((one) => one.after <= RETURN_DAYS)
    const date = back[(near[0] ?? all[0]).at].date
    if (near.length === 0) found.set(line, { kind: 'unsure', why: 'far', date })
    else if (near.length > 1 || (claims.get(near[0].at) ?? 0) > 1) found.set(line, { kind: 'unsure', why: 'many', date })
    else found.set(line, { kind: 'returned', date })
  })
  return found
}
