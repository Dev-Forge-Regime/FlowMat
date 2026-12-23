/** Why a spreadsheet file was not read. The screen words each one (ADR-091). */
export type XlsxProblem =
  | 'tooLarge'
  | 'locked'
  | 'oldOrEncrypted'
  | 'htmlTable'
  | 'broken'
  | 'noSheet'
  | 'tooManyRows'
  | 'tooManyCells'
  | 'formulaWithoutValue'

export class XlsxError extends Error {
  readonly problem: XlsxProblem
  /** The cell the problem is in, such as B3. */
  readonly cell?: string

  constructor(problem: XlsxProblem, cell?: string) {
    super(cell ? `${problem} at ${cell}` : problem)
    this.name = 'XlsxError'
    this.problem = problem
    this.cell = cell
  }
}

export const XLSX_LIMITS = {
  /** The file as chosen. */
  fileBytes: 10 * 1024 * 1024,
  /** Everything taken out of it, whatever its entries claim. */
  inflatedBytes: 50 * 1024 * 1024,
  /** The last row and column a value may be in; the servers take at most 1,000 lines. */
  rows: 10_000,
  columns: 200,
  cells: 200_000,
}
