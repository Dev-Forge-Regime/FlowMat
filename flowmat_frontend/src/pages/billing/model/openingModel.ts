import type { OpeningResultDto, OpeningRowInput } from '../../../entities/billing/api/useOpeningBalances'
import type { LedgerSide } from '../../../entities/billing/api/usePartnerLedger'
import { t } from '../../../shared/i18n/t'
import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'
import { csvCell } from '../../inventory/model/ledgerModel'

/**
 * The columns of a sheet of opening balances and the names read for each (docs/architecture/adr/ADR-126-opening-balances.md
 * decision 4), among them those other programs give a list of what partners owe. Case, spaces, `_` and `-` are ignored.
 */
const COLUMNS: { field: keyof OpeningRowInput; header: string; aliases: string[] }[] = [
  { field: 'partnerCode', header: '거래처코드', aliases: ['partner_code', 'code', '코드'] },
  { field: 'businessNumber', header: '사업자번호', aliases: ['business_number', '사업자등록번호'] },
  { field: 'partnerName', header: '거래처명', aliases: ['partner_name', 'partner', 'name', '거래처', '상호', '상호명', '고객', '고객명', '공급처', '공급처명', '매입처', '매출처'] },
  { field: 'amount', header: '잔액', aliases: ['amount', 'balance', '금액', '미수금', '미수금액', '미수잔액', '미지급금', '미지급금액', '미지급잔액',
    '채권잔액', '채무잔액', '외상매출금', '외상매입금', '기말잔액', '이월잔액'] },
  { field: 'date', header: '전표일', aliases: ['date', 'issue_date', '일자', '발행일', '작성일자', '거래일', '거래일자'] },
  { field: 'dueDate', header: '기한', aliases: ['due_date', 'due', '만기일', '결제일', '결제예정일', '지급기한', '입금예정일'] },
  { field: 'reference', header: '전표번호', aliases: ['reference', 'number', '번호', '문서번호', '계산서번호'] },
  { field: 'note', header: '메모', aliases: ['note', 'memo', '비고', '적요'] },
]

const squash = (header: string) => header.replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[\s_-]+/g, '')

export type OpeningRead =
  | { ok: true; rows: OpeningRowInput[]; ignored: string[] }
  | { ok: false; error: 'empty' | 'noColumns' | 'noRows' | 'duplicate' | 'quoting'; column?: string; detail?: string }

/** The sheet's lines in file order, so the server's row 1 is the line under the names; a partner and an amount column are needed. */
export function openingRowsFromCsv(text: string): OpeningRead {
  let parsed: string[][]
  try {
    parsed = parseCsv(text)
  } catch (error) {
    if (error instanceof CsvParseError) return { ok: false, error: 'quoting', detail: error.message }
    throw error
  }
  const [header, ...data] = parsed
  if (!header) return { ok: false, error: 'empty' }
  const fields = header.map((name) => COLUMNS.find((column) => [column.header, ...column.aliases].some((one) => squash(one) === squash(name)))?.field ?? null)
  // Two amounts on a line are not guessed between.
  const twice = fields.findIndex((field, index) => field !== null && fields.indexOf(field) !== index)
  if (twice >= 0) return { ok: false, error: 'duplicate', column: header[twice].trim() }
  if (!fields.includes('amount') || !['partnerCode', 'businessNumber', 'partnerName'].some((one) => fields.includes(one as keyof OpeningRowInput))) {
    return { ok: false, error: 'noColumns' }
  }
  if (data.length === 0) return { ok: false, error: 'noRows' }
  const rows = data.map((cells) => {
    const row: OpeningRowInput = {}
    fields.forEach((field, index) => {
      if (field) row[field] = (cells[index] ?? '').trim().replace(/^'(?=[=+\-@])/, '')
    })
    return row
  })
  return { ok: true, rows, ignored: header.filter((_, index) => fields[index] === null).map((name) => name.trim()).filter(Boolean) }
}

/** A sheet to fill in: one line for each partner of the side, with the amount left blank; a line left blank is passed over. */
export function openingTemplate(partners: { partnerCode: string | null; businessNumber: string | null; partnerName: string }[]): string {
  return '\uFEFF' + [COLUMNS.map((column) => column.header), ...partners.map((one) => [one.partnerCode ?? '', one.businessNumber ?? '',
    one.partnerName, '', '', '', '', ''])].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

export function readProblem(read: Exclude<OpeningRead, { ok: true }>): string {
  switch (read.error) {
    case 'empty': return t('The file is empty.')
    case 'noColumns': return t('The first line must name the columns: the partner (code, business number or name) and the balance.')
    case 'noRows': return t('The file has nothing under its first line.')
    case 'duplicate': return t('Use only one {column} column, including other names for it.', { column: read.column ?? '' })
    case 'quoting': return t('The file is not valid CSV: {detail}', { detail: read.detail ?? '' })
  }
}

export function openingOutcomeText(outcome: OpeningResultDto['rows'][number]['outcome'], dryRun: boolean): string {
  switch (outcome) {
    case 'entered': return dryRun ? t('Will be entered') : t('Entered')
    case 'already': return t('There already')
    case 'nothing': return t('No balance')
    case 'refused': return t('Cannot be entered')
  }
}

/** What needs a look first, then what will be entered; lines with no balance are only counted. */
export function openingShown(result: OpeningResultDto): { rows: OpeningResultDto['rows']; nothing: number } {
  const order = { refused: 0, already: 1, entered: 2, nothing: 3 }
  const rows = result.rows.filter((row) => row.outcome !== 'nothing')
  return { rows: [...rows].sort((a, b) => order[a.outcome] - order[b.outcome] || a.row - b.row), nothing: result.rows.length - rows.length }
}

export const sideOf = (value: string | null): LedgerSide => value === 'payable' ? 'payable' : 'receivable'
