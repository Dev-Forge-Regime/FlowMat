import { useRef, useState } from 'react'
import {
  useImportPartnersMutation,
  type PartnerDto,
  type PartnerImportResultDto,
  type PartnerImportRowDto,
} from '../../../entities/partner/api/usePartners'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'
import { partnerRowsFromCsv, partnersCsv, type PartnerCsvRead } from '../model/partnerCsvModel'

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

function readError(read: Exclude<PartnerCsvRead, { ok: true }>): string {
  switch (read.error) {
    case 'empty': return t('The file is empty.')
    case 'noKey': return t('The first line must name the columns, with a partner_code or partner_name column.')
    case 'noRows': return t('The file has no partners under its header.')
    case 'duplicate': return t('Use only one {column} column, including other names for it.', { column: read.column ?? '' })
    case 'quoting': return t('The file is not valid CSV: {detail}', { detail: read.detail ?? '' })
  }
}

function actionText(action: PartnerImportResultDto['rows'][number]['action']): string {
  switch (action) {
    case 'create': return t('add')
    case 'update': return t('update')
    case 'unchanged': return t('unchanged')
    case 'skipped': return t('left out')
    case 'error': return t('problem')
  }
}

/**
 * Partners to and from a spreadsheet (docs/architecture/adr/ADR-063-partner-import.md). Export writes the columns the import
 * reads. Import checks the whole file first and shows what each line would do; saving happens only when no line is wrong. A line
 * can be left out (the wrong ones in one press), and the file is then checked again without it.
 */
export function PartnerCsvPanel({ projectId, partners }: { projectId: string; partners: PartnerDto[] }) {
  const importMutation = useImportPartnersMutation(projectId)
  const [file, setFile] = useState<{ name: string; rows: PartnerImportRowDto[]; ignored: string[] } | null>(null)
  const [check, setCheck] = useState<PartnerImportResultDto | null>(null)
  const [done, setDone] = useState<PartnerImportResultDto | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)
  const [leftOut, setLeftOut] = useState<number[]>([])
  const generation = useRef(0)
  /** A new value empties the file input and its sheet choice. */
  const [picker, setPicker] = useState(0)

  async function choose(chosen: TableFile | undefined) {
    if (saving) return
    const mine = ++generation.current
    importMutation.reset()
    setCheck(null)
    setDone(null)
    setFile(null)
    setLeftOut([])
    setProblem(null)
    setChecking(Boolean(chosen))
    if (!chosen) return
    try {
      let text: string
      try {
        text = await chosen.text()
      } catch {
        if (mine === generation.current) setProblem(t('The file could not be read. Choose it again.'))
        return
      }
      if (mine !== generation.current) return
      const read = partnerRowsFromCsv(text)
      if (!read.ok) {
        setProblem(readError(read))
        return
      }
      setFile({ name: chosen.name, rows: read.rows, ignored: read.ignored })
      try {
        const result = await importMutation.mutateAsync({ rows: read.rows, dryRun: true })
        if (mine === generation.current) setCheck(result)
      } catch (error) {
        if (mine === generation.current) setProblem(errorMessage(error, t('The file could not be checked.')))
      }
    } finally {
      if (mine === generation.current) setChecking(false)
    }
  }

  async function leaveOut(rows: number[]) {
    if (!file || checking || saving) return
    const mine = ++generation.current
    const next = [...new Set(rows)].sort((a, b) => a - b)
    const previous = leftOut
    setLeftOut(next)
    setChecking(true)
    setProblem(null)
    try {
      const result = await importMutation.mutateAsync({ rows: file.rows, dryRun: true, skipRows: next })
      if (mine === generation.current) setCheck(result)
    } catch (error) {
      if (mine === generation.current) {
        setLeftOut(previous)
        setProblem(errorMessage(error, t('The file could not be checked.')))
      }
    } finally {
      if (mine === generation.current) setChecking(false)
    }
  }

  async function save() {
    if (!file || !check || check.errors > 0 || check.created + check.updated === 0 || checking || saving) return
    setSaving(true)
    setProblem(null)
    try {
      const result = await importMutation.mutateAsync({ rows: file.rows, dryRun: false, skipRows: leftOut })
      setDone(result)
      setCheck(result.applied ? null : result)
      if (result.applied) {
        setFile(null)
        setLeftOut([])
      }
    } catch (error) {
      setProblem(errorMessage(error, t('The partners could not be saved.')))
    } finally {
      setSaving(false)
    }
  }

  const changes = check ? check.created + check.updated : 0
  const listed = check ? check.rows.filter((row) => row.action !== 'unchanged') : []
  const wrong = check ? check.rows.filter((row) => row.action === 'error').map((row) => row.row) : []
  const lastIn = file ? file.rows.length - leftOut.length <= 1 : true

  return <section aria-label={t('Partners spreadsheet')} aria-busy={checking || saving} className="partner-csv">
    <div className="partner-csv-bar">
      <button type="button" disabled={partners.length === 0}
        onClick={() => download(partnersCsv(partners), `partners-${new Date().toISOString().slice(0, 10)}.csv`)}>
        {t('Export CSV')}
      </button>
      <TableFileInput key={picker} className="partner-csv-file" caption={<span>{t('Import Excel or CSV')}</span>}
        label={t('Import partners file')} disabled={saving} accepts={(csv) => partnerRowsFromCsv(csv).ok}
        onFile={(file) => void choose(file)} />
      <span className="inspector-hint">{t('Found by code, or by name when there is no code; blank cells leave a value as it is. Korean headers such as 거래처명 and 사업자번호 are read too.')}</span>
    </div>
    {problem && <p role="alert" className="partner-csv-error">{problem}</p>}
    {checking && <p role="status">{t('Reading and checking the file...')}</p>}
    {done?.applied && <p role="status" className="partner-csv-done">
      {t('Saved: {added} added, {updated} updated, {unchanged} unchanged, {skipped} left out.',
        { added: done.created, updated: done.updated, unchanged: done.unchanged, skipped: done.skipped })}
    </p>}
    {file && check && <div aria-label={t('Import check')} className="partner-csv-check">
      <p>
        <strong>{file.name}</strong>: {t('{added} to add, {updated} to update, {unchanged} unchanged',
          { added: check.created, updated: check.updated, unchanged: check.unchanged })}
        {check.errors > 0 && <strong className="partner-csv-error">, {t('{count} with problems', { count: check.errors })}</strong>}
        {check.skipped > 0 && <span>, {t('{count} left out', { count: check.skipped })}</span>}
        {file.ignored.length > 0 && <span className="inspector-hint"> · {t('ignored columns: {columns}', { columns: file.ignored.join(', ') })}</span>}
      </p>
      {listed.length > 0 && <table aria-label={t('Lines that change')}>
        <tbody>{listed.map((row) => <tr key={row.row} className={row.action === 'skipped' ? 'partner-csv-skipped' : undefined}>
          <td><input type="checkbox" aria-label={t('Import line {line}', { line: row.row + 1 })}
            checked={!leftOut.includes(row.row)} disabled={checking || saving || (!leftOut.includes(row.row) && lastIn)}
            onChange={(event) => void leaveOut(event.target.checked ? leftOut.filter((one) => one !== row.row) : [...leftOut, row.row])} /></td>
          <td className="inspector-hint">{t('line {line}', { line: row.row + 1 })}</td>
          <td>{row.partnerCode ?? '—'}</td>
          <td>{row.partnerName ?? '—'}</td>
          <td className={row.action === 'error' ? 'partner-csv-error' : undefined}>{actionText(row.action)}</td>
          <td>{translateServerMessage(row.message ?? '')}</td>
        </tr>)}</tbody>
      </table>}
      <div className="partner-csv-bar">
        <button type="button" disabled={check.errors > 0 || changes === 0 || checking || saving} onClick={() => void save()}>
          {changes === 0 ? t('Nothing to save') : t('Save {count} changes', { count: changes })}
        </button>
        {check.errors > 0 && <>
          <button type="button" disabled={checking || saving || wrong.length >= file.rows.length - leftOut.length}
            onClick={() => void leaveOut([...leftOut, ...wrong])}>
            {t('Leave out the {count} lines with problems', { count: wrong.length })}
          </button>
          <span className="inspector-hint">{t('Or fix them and choose the file again.')}</span>
        </>}
      </div>
    </div>}
    {(checking || file) && <button type="button" disabled={saving} className="partner-csv-cancel" onClick={() => { setPicker((n) => n + 1); void choose(undefined) }}>
      {t('Cancel')}
    </button>}
  </section>
}
