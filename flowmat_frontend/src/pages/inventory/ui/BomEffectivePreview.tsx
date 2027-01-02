import { useState, type FormEvent } from 'react'
import { useEffectiveBomQuery } from '../../../entities/bom/api/useBomEffectivity'
import type { BomDto } from '../../../shared/types/api'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { validBomPeriod } from '../model/bomEffectivity'
import { t } from '../../../shared/i18n/t'

/** Preview an explicit project calendar day; this does not create or reselect a work order. */
export function BomEffectivePreview({ projectId, boms }: { projectId: string; boms: BomDto[] }) {
  const [target, setTarget] = useState(''); const [day, setDay] = useState('')
  const [search, setSearch] = useState<{ target: string; day: string } | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const query = useEffectiveBomQuery(projectId, search?.target ?? '', search?.day ?? '')
  const products = new Map(boms.map((bom) => [bom.targetItemId, bom.bomName]))
  function submit(event: FormEvent) {
    event.preventDefault()
    const problem = validBomPeriod(day, day)
    if (!target || !day || problem) { setMessage(problem ?? t('Choose a product and project calendar day.')); return }
    setMessage(null)
    if (search?.target === target && search.day === day) void query.refetch()
    else setSearch({ target, day })
  }
  return <section aria-label={t('BOM effective revision preview')} className="ui-part">
    <h4>{t('Find revision for a date')}</h4>
    <p>{t('This preview does not change a work order or execution. A work order without a chosen BOM gets the revision effective on its planned start.')}</p>
    <form onSubmit={submit} className="ui-toolbar-end">
      <label>{t('Preview product')} <select value={target} required onChange={(event) => { setTarget(event.target.value); setSearch(null); setMessage(null) }}>
        <option value="">{t('Choose a product')}</option>{[...products.entries()].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>{t('Project calendar day')} <input type="date" min="0001-01-01" max="9999-12-31" value={day} required
        onChange={(event) => { setDay(event.target.value); setSearch(null); setMessage(null) }} /></label>
      <button type="submit" disabled={query.isFetching}>{t('Find effective revision')}</button>
    </form>
    {message && <p role="alert">{message}</p>}
    {search && query.isFetching && <p>{t('Finding effective revision...')}</p>}
    {search && query.isError && <p role="alert">{errorMessage(query.error, 'Failed to find the effective revision.')}</p>}
    {search && !query.isFetching && !query.isError && query.data && <p role="status">{t('On {day}: revision v{version}', { day: search.day, version: query.data.bomVersion })}
      {' · '}{query.data.effectiveFrom ?? t('No start limit')} → {query.data.effectiveTo ?? t('No end limit')}</p>}
  </section>
}
