import type { PartnerDto, PartnerImportRowDto } from '../../../entities/partner/api/usePartners'
import { CsvParseError, parseCsv } from '../../inventory/model/itemCsvModel'
import { csvCell } from '../../inventory/model/ledgerModel'

type Field = keyof PartnerImportRowDto

/**
 * The columns, in export order, and the header names read for each on import (docs/architecture/adr/ADR-063-partner-import.md
 * decision 2). Case, spaces, `_` and `-` are ignored, so a list saved from another program can be read with its own Korean
 * headers.
 */
const COLUMNS: { field: Field; header: string; aliases: string[] }[] = [
  { field: 'partnerCode', header: 'partner_code', aliases: ['code', '거래처코드', '코드'] },
  { field: 'partnerName', header: 'partner_name', aliases: ['name', '거래처명', '거래처', '상호', '상호명', '회사명'] },
  { field: 'role', header: 'role', aliases: ['구분', '거래처구분', '유형'] },
  { field: 'businessNumber', header: 'business_number', aliases: ['bizno', '사업자번호', '사업자등록번호'] },
  { field: 'representative', header: 'representative', aliases: ['대표자', '대표자명', '대표'] },
  { field: 'contactName', header: 'contact_name', aliases: ['contact', '담당자', '담당자명'] },
  { field: 'phone', header: 'phone', aliases: ['tel', '전화', '전화번호', '연락처'] },
  { field: 'email', header: 'email', aliases: ['이메일', '메일'] },
  { field: 'address', header: 'address', aliases: ['주소'] },
  { field: 'paymentTermsDays', header: 'payment_terms_days', aliases: ['payment_terms', 'terms', '결제일수', '결제기한'] },
  { field: 'note', header: 'note', aliases: ['memo', '메모', '비고'] },
  { field: 'active', header: 'active', aliases: ['사용', '사용여부'] },
]

export const PARTNER_CSV_HEADER = COLUMNS.map((column) => column.header)

const squash = (header: string) => header.trim().toLowerCase().replace(/[\s_-]+/g, '')

export type PartnerCsvRead =
  | { ok: true; rows: PartnerImportRowDto[]; ignored: string[] }
  | { ok: false; error: 'empty' | 'noKey' | 'noRows' | 'duplicate' | 'quoting'; column?: string; detail?: string }

/**
 * The file's data rows as import rows, by header name. Unknown columns are ignored; a code or a name column is required. Rows
 * keep their order, so the server's row numbers are the data rows counted from 1 (the file line is one more).
 */
export function partnerRowsFromCsv(text: string): PartnerCsvRead {
  let parsed: string[][]
  try {
    parsed = parseCsv(text)
  } catch (error) {
    if (error instanceof CsvParseError) return { ok: false, error: 'quoting', detail: error.message }
    throw error
  }
  const [header, ...data] = parsed
  if (!header) return { ok: false, error: 'empty' }
  const fields = header.map((name) => {
    const key = squash(name)
    return COLUMNS.find((column) => squash(column.header) === key || column.aliases.some((alias) => squash(alias) === key))?.field ?? null
  })
  const duplicate = fields.findIndex((field, index) => field !== null && fields.indexOf(field) !== index)
  if (duplicate >= 0) return { ok: false, error: 'duplicate', column: header[duplicate].trim() }
  if (!fields.includes('partnerCode') && !fields.includes('partnerName')) return { ok: false, error: 'noKey' }
  if (data.length === 0) return { ok: false, error: 'noRows' }
  const rows = data.map((cells) => {
    const row: PartnerImportRowDto = {}
    fields.forEach((field, index) => {
      // The export guards cells that start like a formula with an apostrophe (csvCell); reading it back takes it off.
      if (field) row[field] = (cells[index] ?? '').trim().replace(/^'(?=[=+\-@])/, '')
    })
    return row
  })
  return { ok: true, rows, ignored: header.filter((_, index) => fields[index] === null).map((name) => name.trim()) }
}

/** The partners as CSV in the import's own columns, so an exported file can be edited and imported again unchanged. */
export function partnersCsv(partners: PartnerDto[]): string {
  const lines = partners.map((one) => [
    one.partnerCode ?? '',
    one.partnerName,
    one.customer && one.supplier ? 'both' : one.customer ? 'customer' : 'supplier',
    one.businessNumber ?? '',
    one.representative ?? '',
    one.contactName ?? '',
    one.phone ?? '',
    one.email ?? '',
    one.address ?? '',
    one.paymentTermsDays ?? '',
    one.note ?? '',
    one.active ? 'Y' : 'N',
  ].map(csvCell).join(','))
  return '﻿' + [PARTNER_CSV_HEADER.join(','), ...lines].join('\r\n') + '\r\n'
}
