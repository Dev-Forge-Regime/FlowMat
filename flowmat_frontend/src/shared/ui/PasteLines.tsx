import { useRef, useState } from 'react'
import { t } from '../i18n/t'
import { formatQty } from '../lib/formatQty'
import {
  cellOf, checkPaste, PASTE_FIELDS, PASTE_MOST, readPaste, withColumn, type PasteChecked, type PasteContext, type PastedLine, type PasteField, type PasteRead,
  type PasteRow,
} from '../lib/pasteLines'

function fieldText(field: PasteField): string {
  switch (field) {
    case 'item': return t('Item code')
    case 'quantity': return t('Quantity')
    case 'unitPrice': return t('Unit price')
    case 'dueDate': return t('Day due')
  }
}

/**
 * Lines copied from a sheet, put on the form (docs/benchmark.md of flowmat-erp, paste lines). What each column was taken for is said
 * and can be changed; rows that can be read go on the form together, and the others stay here with the reason, to be put right or
 * dropped. Nothing is saved: the form is, as before.
 */
export function PasteLines({ context, room, blankPrice, codesHint, onLines }: {
  context: PasteContext
  /** How many more lines the form can take. */
  room: number
  /** What becomes of a row without a price. */
  blankPrice: string
  /** Said while codes of the customer cannot be looked up. */
  codesHint?: string
  /** Puts them on the form; the focus is the form's then, unless rows are left here. */
  onLines: (lines: PastedLine[], left: number) => void
}) {
  const [text, setText] = useState('')
  const [read, setRead] = useState<PasteRead | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [added, setAdded] = useState<number | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const panel = useRef<HTMLDetailsElement>(null)
  const put = useRef<HTMLButtonElement>(null)

  /**
   * Once what was just done is drawn: when it took the focused field or button away, the focus goes to that row, else to the first
   * row left, else to the button that puts the rows on the form, else to the text. A focus that is still somewhere stays there.
   */
  function keepFocus(line?: number) {
    setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return
      const field = (row: string) => panel.current?.querySelector<HTMLElement>(`[data-paste-row${row}] :is(input, select)`)
      ;((line !== undefined && field(`="${line}"`)) || field('') || (put.current?.disabled ? null : put.current) || box.current)?.focus()
    })
  }

  function take(next: string) {
    setText(next)
    setAdded(null)
    setProblem(null)
    setRead(null)
    if (!next.trim()) return
    const told = readPaste(next, context)
    if (told.ok) return setRead(told.read)
    setProblem(told.error === 'oneColumn' ? t('There is only one column. Copy the item code and the quantity together from the sheet.')
      : told.error === 'tooMany' ? t('Paste at most {count} rows at a time.', { count: PASTE_MOST }) : t('There are no rows under the names.'))
  }

  const columns = read?.columns ?? []
  const missing = (['item', 'quantity'] as const).filter((field) => !columns.includes(field))
  const checked = read && missing.length === 0 ? checkPaste(read.rows, columns, context) : []
  const found = checked.flatMap((one) => one.ok ? [one.found] : [])
  const wrong = checked.filter((one): one is Extract<PasteChecked, { ok: false }> => !one.ok)
  const unused = columns.flatMap((field, at) => field ? [] : [at])

  function putOn() {
    const lines = new Set(found.map((one) => one.line))
    const left = read!.rows.filter((row) => !lines.has(row.line))
    onLines(found, left.length)
    setAdded(found.length)
    setText('')
    setRead(left.length ? { ...read!, rows: left } : null)
    if (left.length) keepFocus()
  }

  function changeRow(line: number, change: (row: PasteRow) => PasteRow) {
    setRead({ ...read!, rows: read!.rows.map((row) => row.line === line ? change(row) : row) })
    keepFocus(line)
  }

  function drop(line: number) {
    const at = wrong.findIndex((one) => one.line === line)
    const rows = read!.rows.filter((row) => row.line !== line)
    keepFocus(wrong[at + 1]?.line ?? wrong[at - 1]?.line)
    setRead(rows.length ? { ...read!, rows } : null)
  }

  const columnName = (at: number) => read!.header?.[at] || read!.rows.map((row) => row.cells[at]).find(Boolean) || t('empty')

  return <details ref={panel} className="paste-lines" onToggle={(event) => { if (event.currentTarget.open) box.current?.focus() }}
    onKeyDown={(event) => {
      // Enter in a field here does not save the form around it.
      if (event.key === 'Enter' && event.target instanceof HTMLInputElement) event.preventDefault()
    }}>
    <summary>{t('Paste from a sheet')}</summary>
    <div className="ui-stack--snug paste-lines__body">
      <label>{t('Cells copied from a sheet')}<textarea ref={box} rows={3} value={text} spellCheck={false}
        placeholder={t('item code, quantity, unit price, day due')} onChange={(event) => take(event.target.value)} /></label>
      <p className="inspector-hint ui-flush">{t('Copy the line with the column names too, and the columns are read by them.')} {blankPrice}{codesHint ? ` ${codesHint}` : ''}</p>
      {problem && <p role="alert" className="ui-flush">{problem}</p>}
      {added !== null && <p role="status" className="ui-flush">{t('{count} lines put on the form. They are saved with it.', { count: added })}</p>}
      {read && <>
        <fieldset className="paste-lines__columns">
          <legend>{t('What each column is')}</legend>
          {columns.map((field, at) => <label key={at}>{t('Column {n}: {name}', { n: at + 1, name: columnName(at) })}
            <select value={field ?? ''} onChange={(event) => setRead({ ...read, columns: withColumn(columns, at, (event.target.value || null) as PasteField | null) })}>
              <option value="">{t('not used')}</option>
              {PASTE_FIELDS.map((one) => <option key={one} value={one}>{fieldText(one)}</option>)}
            </select></label>)}
        </fieldset>
        {missing.length > 0 && <p role="alert" className="ui-flush">{t('Say which column is: {fields}.', { fields: missing.map(fieldText).join(', ') })}</p>}
        {unused.length > 0 && <p role="status" className="ui-flush ui-warning">
          {t('Not used: {columns}', { columns: unused.map((at) => t('Column {n}: {name}', { n: at + 1, name: columnName(at) })).join(' · ') })}</p>}
      </>}
      {found.length > 0 && <>
        <div className="ui-scroll-x" role="group" aria-label={t('Rows that were read')} tabIndex={0}>
          <table aria-label={t('Rows that were read')} data-width="full" data-align="left">
            <thead><tr><th>{t('Row')}</th><th>{t('Item')}</th><th className="num">{t('Quantity')}</th><th className="num">{t('Unit price')}</th><th>{t('Day due')}</th></tr></thead>
            <tbody>{found.map((one) => <tr key={one.line}>
              <td>{one.line}</td><td>{one.item.itemCode} · {one.item.itemName}</td><td className="num">{formatQty(Number(one.quantity))}</td>
              <td className="num">{one.unitPrice ? formatQty(Number(one.unitPrice)) : t('blank')}</td><td className="ui-nowrap-text">{one.dueDate || '—'}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {found.length > room && <p role="alert" className="ui-flush">{t('The form can take {count} more lines. Paste fewer rows.', { count: Math.max(0, room) })}</p>}
        <button ref={put} type="button" data-align="start" disabled={found.length > room} onClick={putOn}>{t('Put {count} lines on the form', { count: found.length })}</button>
      </>}
      {wrong.length > 0 && <section aria-label={t('Rows to put right')} className="ui-stack--snug">
        <p role="status" className="ui-flush"><strong>{t('{count} rows cannot be put on the form yet. Put them right or drop them.', { count: wrong.length })}</strong></p>
        {wrong.map((one) => {
          const row = read!.rows.find((each) => each.line === one.line)!
          return <div key={one.line} data-paste-row={one.line} role="group" aria-label={t('Row {n}', { n: one.line })} className="paste-lines__row">
            <p className="ui-flush ui-warning">{t('Row {n}', { n: one.line })}: {one.reason}</p>
            {one.choices.length > 0 && <label>{t('Which item')}<select value={row.itemId ?? ''}
              onChange={(event) => changeRow(one.line, (was) => ({ ...was, itemId: event.target.value || undefined }))}>
              <option value="">{t('Choose an item')}</option>
              {one.choices.map((item) => <option key={item.itemId} value={item.itemId}>{item.itemCode} · {item.itemName}</option>)}
            </select></label>}
            {PASTE_FIELDS.filter((field) => columns.includes(field)).map((field) => <label key={field}>{fieldText(field)}
              <RowCell value={cellOf(row, columns, field)} onValue={(value) =>
                changeRow(one.line, (was) => ({ line: was.line, cells: was.cells.map((cell, at) => at === columns.indexOf(field) ? value : cell) }))} /></label>)}
            <button type="button" aria-label={t('Drop row {n}', { n: one.line })} onClick={() => drop(one.line)}>{t('Drop')}</button>
          </div>
        })}
      </section>}
    </div>
  </details>
}

/** A cell being put right: taken when it is left or on Enter, so that a row does not go while it is still being typed. */
function RowCell({ value, onValue }: { value: string; onValue: (value: string) => void }) {
  const [typed, setTyped] = useState(value)
  const take = () => { if (typed.trim() !== value) onValue(typed.trim()) }
  return <input value={typed} maxLength={100} onChange={(event) => setTyped(event.target.value)} onBlur={take}
    onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) take() }} />
}
