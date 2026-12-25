import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState, type FormEvent } from 'react'
import { useItemDisposalCost } from '../../../entities/catalog/api/useItemDisposalCost'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { formatQty } from '../../../shared/lib/formatQty'
import { disposalChangeText, disposalCostInput } from '../model/disposalCostModel'
import { t } from '../../../shared/i18n/t'

/**
 * What getting rid of one unit of the item costs, apart from its unit cost (docs/domain/bom-by-products.md WD6). The loaded
 * version stays with dirty inputs until the editor explicitly reloads.
 */
export function ItemDisposalCostPanel({ itemId, unit }: { itemId: string; unit: string }) {
  const { query, save, history } = useItemDisposalCost(itemId)
  const [draft, setDraft] = useState<{ text: string; version: number } | null>(null)
  const [inputError, setInputError] = useState<string | null>(null)
  const status = errorStatus(save.error)
  const unconfirmed = Boolean(save.error) && !(status != null && status >= 400 && status < 500)
  const cost = query.data
  const text = draft?.text ?? (cost?.disposalCost == null ? '' : String(cost.disposalCost))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!cost) return
    const parsed = disposalCostInput(text)
    setInputError(parsed.error)
    if (parsed.error) return
    const expectedVersion = draft?.version ?? cost.version
    // A save without editing (including clearing an unset cost) also needs a stable retry snapshot.
    setDraft({ text, version: expectedVersion })
    try {
      await save.mutateAsync({ disposalCost: parsed.disposalCost, expectedVersion })
      setDraft(null)
    } catch { /* Preserve the editor's values and version. */ }
  }
  const error = inputError ?? (save.error ? errorMessage(save.error) : query.isError ? errorMessage(query.error) : null)
  return <section aria-label={t('Item disposal cost')} className="ui-stack--snug ui-subsection">
    <strong>{t('Disposal cost')}</strong>
    <p className="inspector-hint ui-flush">{t('What disposing of one {unit} costs when it comes out of a batch as waste. Not its unit cost; material cost is separate.', { unit })}</p>
    {cost && !query.isError && <p className="ui-flush ui-caption">
      {t('Current disposal cost: {cost}', { cost: cost.disposalCost == null ? t('not set') : t('{cost} per {unit}', { cost: formatQty(cost.disposalCost), unit }) })}
    </p>}
    <form onSubmit={(event) => void submit(event)} className="ui-toolbar-end">
      <label>{t('Disposal cost per {unit}', { unit })} <input type="number" min="0" max="9999999999.9999" step="0.0001" value={text}
        disabled={!cost || query.isError || save.isPending || unconfirmed}
        onChange={(event) => { setDraft({ text: event.target.value, version: draft?.version ?? cost!.version }); setInputError(null) }} /></label>
      <button type="submit" disabled={!cost || query.isError || query.isFetching || save.isPending}>{t('Save disposal cost')}</button>
      <button type="button" disabled={save.isPending || query.isFetching} onClick={() => {
        setDraft(null); setInputError(null); save.reset(); void query.refetch()
      }}>{t('Reload current disposal cost')}</button>
    </form>
    <p className="inspector-hint ui-flush">{t('Blank clears the cost. Zero is free disposal. Reload discards unsaved edits.')}</p>
    {error && <p role="alert" className="ui-flush ui-danger">{error}</p>}
    {unconfirmed && <p role="status" className="ui-flush">{t('Disposal cost save is unconfirmed. Retry with these values to recover the saved cost.')}</p>}
    {(history.data?.length ?? 0) > 0 && <ul aria-label={t('Disposal cost changes')} className="ui-list ui-caption">
      {history.data!.slice(0, 5).map((change, index) => <li key={`${change.changedAt}-${index}`}>
        {disposalChangeText(change, formatQty)}{' '}
        <span className="inspector-hint">· {change.changedBy} · {new Date(change.changedAt).toLocaleString(dateLocale())}</span>
      </li>)}
    </ul>}
  </section>
}
