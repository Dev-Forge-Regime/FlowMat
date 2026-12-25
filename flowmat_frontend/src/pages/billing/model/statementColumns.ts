import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'

/** The names of the other side's amount column, for finding money that came back (ADR-100). */
export const WITHDRAWN = ['withdrawal', '출금액', '출금', '출금금액', '출금액(원)', '찾으신금액', '찾으신금액(원)', '지급금액']
export const DEPOSITED = ['deposit', '입금액', '입금', '입금금액', '맡기신금액', '맡기신금액(원)', '입금액(원)']

/** A statement's rows; none when the file's quoting cannot be read. */
export function statementRows(text: string): string[][] {
  try {
    return parseCsv(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    if (error instanceof CsvParseError) return []
    throw error
  }
}
