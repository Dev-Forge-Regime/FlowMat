import { useRef, useState } from 'react'
import { TableFileInput, type TableFile } from '../../../shared/ui/TableFileInput'
import { useImportItemsMutation } from '../../../entities/catalog/api/useImportItemsMutation'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { ItemDto, ItemImportResultDto, ItemImportRowDto, UnitDto } from '../../../shared/types/api'
import { itemsCsv, rowsFromCsv, rowsWithoutUnit } from '../model/itemCsvModel'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { nameOf, t } from '../../../shared/i18n/t'

function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

/**
 * Items to and from a spreadsheet (docs/domain/item-import.md). Export writes the columns the import reads. Import checks
 * the whole file first and shows what would change; saving happens only when no row is wrong. A line can be left out
 * (the wrong ones in one press), and the file is then checked again without it, so the rest can still be saved.
 */
export function ItemCsvPanel({ projectId, items, units }: { projectId: string; items: ItemDto[]; units: UnitDto[] }) {
  const importMutation = useImportItemsMutation(projectId)
  const [file, setFile] = useState<{ name: string; rows: ItemImportRowDto[]; ignored: string[] } | null>(null)
  const [check, setCheck] = useState<ItemImportResultDto | null>(null)
  const [done, setDone] = useState<ItemImportResultDto | null>(null)
  const [readError, setReadError] = useState<string | null>(null)
  const [checking, setChecking] = useState(false)
  const [saving, setSaving] = useState(false)
  /** Rows left out of the import, by their number from 1. */
  const [leftOut, setLeftOut] = useState<number[]>([])
  /** Rows given a unit here, which the file left blank; they stay listed so the choice can be changed. */
  const [givenUnit, setGivenUnit] = useState<number[]>([])
  const selectionGeneration = useRef(0)
  /** A new value empties the file input and its sheet choice. */
  const [picker, setPicker] = useState(0)
  const unitCodes = new Map(units.map((unit) => [unit.unitId, unit.unitCode]))

  async function choose(chosen: TableFile | undefined) {
    if (saving) return
    const generation = ++selectionGeneration.current
    importMutation.reset()
    setCheck(null)
    setDone(null)
    setFile(null)
    setLeftOut([])
    setGivenUnit([])
    setReadError(null)
    setChecking(Boolean(chosen))
    if (!chosen) return
    try {
      let text: string
      try {
        text = await chosen.text()
      } catch {
        if (generation === selectionGeneration.current) setReadError(t('The item file could not be read. Choose the file again.'))
        return
      }
      if (generation !== selectionGeneration.current) return
      const parsed = rowsFromCsv(text)
      if (!parsed.ok) {
        setReadError(parsed.error)
        return
      }
      setFile({ name: chosen.name, rows: parsed.rows, ignored: parsed.ignored })
      try {
        const result = await importMutation.mutateAsync({ rows: parsed.rows, dryRun: true })
        if (generation === selectionGeneration.current) setCheck(result)
      } catch (error) {
        if (generation === selectionGeneration.current) setReadError(errorMessage(error, t('The file could not be checked.')))
      }
    } finally {
      if (generation === selectionGeneration.current) setChecking(false)
    }
  }

  const leaveOut = (rows: number[]) => checkAgain(rows)

  /** Gives rows the unit the file left blank; a blank choice takes it back. Nothing is saved yet. */
  function giveUnit(numbers: number[], unitCode: string) {
    if (!file) return
    setGivenUnit((given) => [...new Set([...given, ...numbers])])
    void checkAgain(leftOut, file.rows.map((row, index) => (numbers.includes(index + 1) ? { ...row, unitCode } : row)))
  }

  /** Checks the file again with these rows left out or changed; the earlier check stays until the new one answers. */
  async function checkAgain(rows: number[], sent = file?.rows ?? []) {
    if (!file || checking || saving) return
    const generation = ++selectionGeneration.current
    const next = [...new Set(rows)].sort((a, b) => a - b)
    const previous = leftOut
    // The tick moves at once; what each line would do follows when the check answers.
    setLeftOut(next)
    setFile({ ...file, rows: sent })
    setChecking(true)
    setReadError(null)
    try {
      const result = await importMutation.mutateAsync({ rows: sent, dryRun: true, skipRows: next })
      if (generation === selectionGeneration.current) setCheck(result)
    } catch (error) {
      if (generation === selectionGeneration.current) {
        // The shown check is still the one for the earlier choice.
        setLeftOut(previous)
        setFile(file)
        setReadError(errorMessage(error, t('The file could not be checked.')))
      }
    } finally {
      if (generation === selectionGeneration.current) setChecking(false)
    }
  }

  async function save() {
    if (!file || !check || check.errors > 0 || check.created + check.updated === 0 || checking || saving) return
    setSaving(true)
    setReadError(null)
    try {
      const result = await importMutation.mutateAsync({ rows: file.rows, dryRun: false, skipRows: leftOut })
      setDone(result)
      setCheck(result.applied ? null : result)
      if (result.applied) {
        setFile(null)
        setLeftOut([])
        setGivenUnit([])
      }
    } catch (error) {
      setReadError(errorMessage(error, t('The item changes could not be confirmed.')))
    } finally {
      setSaving(false)
    }
  }

  const changes = check ? check.created + check.updated : 0
  const noUnit = file && check ? rowsWithoutUnit(file.rows, check.rows, items) : []
  const asksUnit = (row: number) => noUnit.includes(row) || (givenUnit.includes(row) && !leftOut.includes(row))
  const listed = check ? check.rows.filter((row) => row.action !== 'unchanged' || asksUnit(row.row)) : []
  const unitChoices = units.filter((unit) => unit.activeYn === 'Y').map((unit) => (
    <option key={unit.unitId} value={unit.unitCode}>{unit.unitCode} · {nameOf('unit', unit.unitName)}</option>
  ))
  const wrong = check ? check.rows.filter((row) => row.action === 'error').map((row) => row.row) : []
  // Leaving out every line is refused by the server, so the last line that is still in cannot be taken out.
  const lastIn = file ? file.rows.length - leftOut.length <= 1 : true

  return (
    <section aria-busy={checking || saving} aria-label={t('Items spreadsheet')} className="ui-grid ui-form--spaced ui-small">
      <div className="ui-wrap-row">
        <button
          type="button"
          disabled={items.length === 0}
          onClick={() => download(itemsCsv(items, (id) => unitCodes.get(id)), `items-${new Date().toISOString().slice(0, 10)}.csv`)}
        >
          {t('Export CSV')}
        </button>
        <TableFileInput key={picker} className="ui-inline-flex" caption={<span>{t('Import Excel or CSV')}</span>}
          label={t('Import items file')} disabled={saving} accepts={(csv) => rowsFromCsv(csv).ok} onFile={(file) => void choose(file)} />
        <span className="inspector-hint">{t('Matched by item code: new codes are added, existing ones updated; blank cells leave a value as it is.')}</span>
      </div>
      {readError && <p role="alert" className="ui-danger ui-flush">{readError}</p>}
      {checking && <p role="status" className="ui-flush">{t('Reading and checking item file...')}</p>}
      {done?.applied && (
        <p role="status" className="ui-success ui-flush">
          {t('Saved: {added} added, {updated} updated, {unchanged} unchanged',
            { added: done.created, updated: done.updated, unchanged: done.unchanged })}
          {done.skipped > 0 ? `, ${t('{count} left out', { count: done.skipped })}` : ''}.
        </p>
      )}
      {file && check && (
        <div aria-label={t('Import check')} className="ui-preview ui-preview--roomy">
          <p className="ui-mb6">
            <strong>{file.name}</strong>: {t('{added} to add, {updated} to update, {unchanged} unchanged',
              { added: check.created, updated: check.updated, unchanged: check.unchanged })}
            {check.errors > 0 && <strong className="ui-danger">, {t('{count} with problems', { count: check.errors })}</strong>}
            {check.skipped > 0 && <span>, {t('{count} left out', { count: check.skipped })}</span>}
            {file.ignored.length > 0 && <span className="ui-dim"> · {t('ignored columns: {columns}', { columns: file.ignored.join(', ') })}</span>}
          </p>
          {noUnit.length > 0 && (
            <div role="note" aria-label={t('Items without a unit')} className="ui-para">
              <p className="ui-warning ui-tight">
                {t('{count} line(s) have no unit. Amounts of such an item are not converted: 500 g counts as 500, in BOMs, plans and costs. Choose a unit here, or fill the unit column and choose the file again.',
                  { count: noUnit.length })}
              </p>
              {noUnit.length > 1 && (
                <label className="ui-inline-flex">
                  <span>{t('Unit for all of them')}</span>
                  <select value="" disabled={checking || saving} onChange={(e) => giveUnit(noUnit, e.target.value)}>
                    <option value="" disabled>{t('Choose a unit')}</option>
                    {unitChoices}
                  </select>
                </label>
              )}
            </div>
          )}
          {listed.length > 0 && (
            <div className="ui-scroll-x">
              <table data-width="full" data-size="caption">
                <tbody>
                  {listed.map((row) => (
                    <tr key={row.row} className="ui-row" style={{ opacity: row.action === 'skipped' ? 0.6 : 1 }}>
                      <td className="ui-cell--snug ui-cell--shrink">
                        <input
                          type="checkbox"
                          aria-label={t('Import line {line}', { line: row.row + 1 })}
                          title={t('Untick to leave this line out of the import')}
                          checked={!leftOut.includes(row.row)}
                          disabled={checking || saving || (!leftOut.includes(row.row) && lastIn)}
                          onChange={(e) => void leaveOut(e.target.checked
                            ? leftOut.filter((one) => one !== row.row)
                            : [...leftOut, row.row])}
                        />
                      </td>
                      <td className="ui-cell--snug ui-nowrap-text ui-meta--faint">{t('line {line}', { line: row.row + 1 })}</td>
                      <td className="ui-cell--snug">
                        <code>{row.itemCode ?? '-'}</code>
                      </td>
                      <td className="ui-cell--snug" style={{ color: row.action === 'error' ? 'var(--danger)' : undefined, fontWeight: row.action === 'error' ? 600 : 400 }}>
                        {row.action === 'create' ? t('add') : row.action === 'skipped' ? t('left out') : row.action === 'update' ? t('update')
                          : row.action === 'unchanged' ? t('unchanged') : t('error')}
                      </td>
                      <td className="ui-cell--snug">
                        {translateServerMessage(row.message ?? '')}
                        {asksUnit(row.row) && (
                          <select aria-label={t('Unit for line {line}', { line: row.row + 1 })} value={file.rows[row.row - 1].unitCode ?? ''}
                            disabled={checking || saving} onChange={(e) => giveUnit([row.row], e.target.value)}>
                            <option value="">{t('no unit')}</option>
                            {unitChoices}
                          </select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="ui-inline ui-follow">
            <button type="button" disabled={check.errors > 0 || changes === 0 || checking || saving} onClick={() => void save()}>
              {changes === 0 ? t('Nothing to save') : changes === 1 ? t('Save 1 change') : t('Save {count} changes', { count: changes })}
            </button>

            {check.errors > 0 && (
              <>
                <button type="button" disabled={checking || saving || wrong.length >= (file.rows.length - leftOut.length)}
                  onClick={() => void leaveOut([...leftOut, ...wrong])}>
                  {wrong.length === 1 ? t('Leave out the 1 line with problems') : t('Leave out the {count} lines with problems', { count: wrong.length })}
                </button>
                <span className="inspector-hint">{t('Or fix them and choose the file again.')}</span>
              </>
            )}
          </div>
        </div>
      )}
      {(checking || file) && (
        <button type="button" disabled={saving} data-tone="ghost" data-align="start" onClick={() => { setPicker((n) => n + 1); void choose(undefined) }}>
          {t('Cancel')}
        </button>
      )}
    </section>
  )
}
