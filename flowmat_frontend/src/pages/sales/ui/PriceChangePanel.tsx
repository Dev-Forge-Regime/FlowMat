import { useState } from 'react'
import type { PartnerDto } from '../../../entities/partner/api/usePartners'
import { useAllSalesPricesQuery, usePriceChangeMutation, type SheetResultDto } from '../../../entities/sales/api/useValueSheets'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { localToday } from '../../../shared/lib/localDate'
import { DateInput } from '../../../shared/ui/DateInput'
import { changeOf, differenceText, EMPTY_RULE, priceRows, pricesOf, ruleInput, ruleText, typedValue, type RuleForm } from '../model/priceChangeModel'
import { typedPrice } from './PriceListPanel'

const MOST = 1000
const priceText = (value: string) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 4 })

/**
 * Many customer prices raised or lowered at once (docs/architecture/adr/ADR-128-price-changes.md): chosen by customer and item group,
 * looked at with the price now beside the new one, some left out or typed by hand, and then saved from today or a later day.
 */
export function PriceChangePanel({ projectId, partners, items }: {
  projectId: string
  partners: PartnerDto[]
  items: { itemId: string; details?: { itemGroup: string | null } }[]
}) {
  const [open, setOpen] = useState(false)
  return <details className="price-list" onToggle={(event) => { if (event.target === event.currentTarget) setOpen(event.currentTarget.open) }}>
    <summary>{t('Change many prices')}</summary>
    {open && <Change projectId={projectId} partners={partners} items={items} />}
  </details>
}

function Change({ projectId, partners, items }: Parameters<typeof PriceChangePanel>[0]) {
  const all = useAllSalesPricesQuery(projectId)
  const [partnerId, setPartnerId] = useState('')
  const [group, setGroup] = useState('')
  const [rule, setRule] = useState<RuleForm>(EMPTY_RULE)
  const [from, setFrom] = useState('')
  const look = usePriceChangeMutation(projectId)
  const save = usePriceChangeMutation(projectId)
  /** What was asked about, in the order of the answer's lines. */
  const [asked, setAsked] = useState<string[]>([])
  const [leftOut, setLeftOut] = useState<ReadonlySet<number>>(new Set())
  const [typed, setTyped] = useState<Record<number, string>>({})
  const groupOf = new Map(items.flatMap((one) => one.details?.itemGroup ? [[one.itemId, one.details.itemGroup] as const] : []))
  const known = new Set(items.map((one) => one.itemId))
  // A deleted item is on no new quote, so its price is nobody's business here.
  const prices = (all.data ?? []).filter((one) => known.has(one.itemId))
  const chosen = pricesOf(prices, partnerId, group, groupOf)
  const withPrices = new Set(prices.map((one) => one.partnerId))
  const groups = [...new Set(prices.flatMap((one) => groupOf.get(one.itemId) ?? []))].sort((a, b) => a.localeCompare(b))
  const today = localToday(new Date())

  /** What was looked at is of the choices it was looked at with. */
  function changed(apply: () => void) {
    apply()
    look.reset()
    save.reset()
  }

  function lookAt(priceIds: string[]) {
    save.reset()
    setAsked(priceIds)
    setLeftOut(new Set())
    setTyped({})
    look.mutate({ dryRun: true, from: from || null, rule: ruleInput(rule), rows: priceIds.map((priceId) => ({ priceId })) })
  }

  const rows = look.data ? priceRows(look.data, asked, leftOut, typed) : []
  const wrong = rows.some((one) => typedPrice(one.unitPrice) === null)
  return <div className="ui-stack--snug value-sheet">
    <p className="inspector-hint ui-flush">{t('Quotes and orders already written keep their prices; quotes written later take the new ones.')}</p>
    {all.isError && <p role="alert" className="ui-flush">{errorMessage(all.error)}</p>}
    <div className="value-sheet__bar">
      <label>{t('Customer')}{' '}<select aria-label={t('Customer whose prices change')} value={partnerId} onChange={(event) => changed(() => setPartnerId(event.target.value))}>
        <option value="">{t('Every customer')}</option>
        {partners.filter((one) => withPrices.has(one.partnerId)).map((one) => <option key={one.partnerId} value={one.partnerId}>{one.partnerName}</option>)}
      </select></label>
      <label>{t('Item group')}{' '}<select value={group} onChange={(event) => changed(() => setGroup(event.target.value))}>
        <option value="">{t('Every item')}</option>
        {groups.map((one) => <option key={one} value={one}>{one}</option>)}
      </select></label>
    </div>
    <div className="value-sheet__bar">
      <label>{t('Direction')}{' '}<select value={rule.way} onChange={(event) => changed(() => setRule({ ...rule, way: event.target.value as RuleForm['way'] }))}>
        <option value="raise">{t('Go up')}</option><option value="lower">{t('Go down')}</option></select></label>
      <label>{t('How much')}{' '}<input inputMode="decimal" data-width="short" value={rule.value} onChange={(event) => changed(() => setRule({ ...rule, value: event.target.value }))} /></label>
      <label>{t('Counted in')}{' '}<select value={rule.by} onChange={(event) => changed(() => setRule({ ...rule, by: event.target.value as RuleForm['by'] }))}>
        <option value="percent">%</option><option value="amount">{t('won')}</option></select></label>
      <label>{t('Round to')}{' '}<select value={rule.unit} onChange={(event) => changed(() => setRule({ ...rule, unit: event.target.value as RuleForm['unit'] }))}>
        {(['0.01', '1', '10', '100'] as const).map((one) => <option key={one} value={one}>{t('{unit} won', { unit: one })}</option>)}</select></label>
      <label>{t('Rounding')}{' '}<select value={rule.round} onChange={(event) => changed(() => setRule({ ...rule, round: event.target.value as RuleForm['round'] }))}>
        <option value="nearest">{t('to the nearest')}</option><option value="up">{t('up')}</option><option value="down">{t('down')}</option></select></label>
      <label>{t('From day')}{' '}<DateInput value={from} onChange={(day) => changed(() => setFrom(day))} /></label>
    </div>
    <p role="status" className="ui-flush">{typedValue(rule.value) ? ruleText(rule) : t('Say how much the prices change.')}{' '}
      {from && from > today ? t('The new prices hold for order dates from {date}; until then the prices stay.', { date: from }) : t('The new prices hold from today.')}</p>
    {from && from < today && <p role="alert" className="ui-flush">{t('The new prices start today or later.')}</p>}
    {chosen.length > MOST && <p role="alert" className="ui-flush">{t('At most {count} prices at a time. Choose a customer or an item group.', { count: MOST })}</p>}
    <button type="button" data-align="start" disabled={chosen.length === 0 || chosen.length > MOST || !typedValue(rule.value) || Boolean(from && from < today) || look.isPending || save.isPending}
      onClick={() => lookAt(chosen.map((one) => one.priceId))}>{t('Look at {count} prices', { count: chosen.length })}</button>
    {look.isPending && <p role="status" className="ui-flush">{t('Loading...')}</p>}
    {look.isError && <p role="alert" className="ui-flush">{errorMessage(look.error)}</p>}
    {look.data && !save.data && <>
      <p role="status" className="ui-flush">{t('{changed} to change, {same} stay the same, {refused} cannot be changed here.',
        { changed: look.data.changed, same: look.data.same, refused: look.data.refused })}</p>
      <Looked told={look.data} leftOut={leftOut} typed={typed} onLeave={setLeftOut} onType={(line, value) => setTyped({ ...typed, [line]: value })}
        nameOf={(line) => nameOf(prices, partners, asked[line - 1])} />
      <button type="button" data-align="start" disabled={rows.length === 0 || wrong || save.isPending}
        onClick={() => save.mutate({ dryRun: false, from: from || null, rule: null, rows })}>{t('Change {count} prices', { count: rows.length })}</button>
      {wrong && <p role="alert" className="ui-flush">{t('A price is 0 or more, with at most four decimals.')}</p>}
    </>}
    {save.isError && <p role="alert" className="ui-flush">{errorMessage(save.error)} {t('Some may have been saved. Saving again changes nothing twice.')}</p>}
    {save.data && <>
      <p role="status" className="ui-flush"><strong>{t('{changed} changed, {same} already so, {refused} not changed.',
        { changed: save.data.changed, same: save.data.same, refused: save.data.refused })}</strong></p>
      {save.data.refused > 0 && <ul aria-label={t('Prices not changed')} className="ui-flush">{save.data.rows.filter((row) => row.outcome === 'refused').map((row) =>
        <li key={row.line}>{nameOf(prices, partners, save.variables!.rows[row.line - 1].priceId)}: {translateServerMessage(row.message ?? '')}</li>)}</ul>}
    </>}
  </div>
}

function nameOf(prices: { priceId: string; partnerId: string; itemCode: string | null; itemName: string | null }[], partners: PartnerDto[], priceId: string): string {
  const price = prices.find((one) => one.priceId === priceId)
  if (!price) return '—'
  return [partners.find((one) => one.partnerId === price.partnerId)?.partnerName, price.itemCode, price.itemName].filter(Boolean).join(' · ')
}

function Looked({ told, leftOut, typed, onLeave, onType, nameOf: name }: {
  told: SheetResultDto
  leftOut: ReadonlySet<number>
  typed: Record<number, string>
  onLeave: (next: ReadonlySet<number>) => void
  onType: (line: number, value: string) => void
  nameOf: (line: number) => string
}) {
  const able = told.rows.filter((row) => row.outcome === 'changed').map((row) => row.line)
  return <div className="ui-scroll-x" role="group" aria-label={t('Prices that were looked at')} tabIndex={0}>
    <table aria-label={t('Prices that were looked at')} data-width="full" data-align="left">
      <thead><tr><th><input type="checkbox" aria-label={t('All prices')} disabled={able.length === 0} checked={able.length > 0 && able.every((line) => !leftOut.has(line))}
        onChange={(event) => onLeave(event.target.checked ? new Set() : new Set(able))} /></th>
        <th>{t('Customer and item')}</th><th className="num">{t('Price now')}</th><th>{t('New price')}</th><th className="num">{t('Change')}</th></tr></thead>
      <tbody>{told.rows.map((row) => {
        const change = row.outcome === 'changed' ? changeOf(row) : null
        const called = name(row.line)
        if (!change) {
          return <tr key={row.line}><td /><td>{called}</td>
            <td colSpan={3} className="ui-warning">{row.outcome === 'same' ? t('The price stays the same.') : translateServerMessage(row.message ?? '')}</td></tr>
        }
        const next = typed[row.line] ?? change.next
        return <tr key={row.line}>
          <td><input type="checkbox" aria-label={t('Change the price of {name}', { name: called })} checked={!leftOut.has(row.line)} onChange={(event) => {
            const now = new Set(leftOut)
            if (event.target.checked) now.delete(row.line); else now.add(row.line)
            onLeave(now)
          }} /></td>
          <td>{called}</td><td className="num">{priceText(change.now)}</td>
          <td><input aria-label={t('New price of {name}', { name: called })} inputMode="decimal" data-width="short" value={next} disabled={leftOut.has(row.line)}
            onChange={(event) => onType(row.line, event.target.value)} /></td>
          <td className="num">{differenceText(change.now, next) ?? '—'}</td>
        </tr>
      })}</tbody>
    </table>
  </div>
}
