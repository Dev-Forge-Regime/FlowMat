import { useState, type FormEvent } from 'react'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useProjectMembersQuery } from '../../../entities/project/api/useProjectMembersQuery'
import { useBomEffectivityMutation, useBomEffectivityQuery, type BomEffectivity,
  type BomEffectivityInput } from '../../../entities/bom/api/useBomEffectivity'
import type { BomDto } from '../../../shared/types/api'
import { dateLocale } from '../../../shared/lib/dateLocale'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { validBomPeriod } from '../model/bomEffectivity'
import { BomEffectivePreview } from './BomEffectivePreview'
import { t, nameOf } from '../../../shared/i18n/t'

const showPeriod = (from: string | null, to: string | null) => `${from ?? t('No start limit')} → ${to ?? t('No end limit')}`
export function BomPeriodsPanel({ projectId, boms }: { projectId: string; boms: BomDto[] }) {
  const [bomId, setBomId] = useState('')
  const current = useBomEffectivityQuery(projectId, bomId)
  const mutation = useBomEffectivityMutation(projectId)
  const members = useProjectMembersQuery(projectId)
  const me = useCurrentUserQuery().data?.userId
  const role = members.data?.find((member) => member.userId === me && member.memberStatus === 'active')?.projectRole
  const [base, setBase] = useState<BomEffectivity | null>(null)
  const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [reason, setReason] = useState('')
  const [message, setMessage] = useState<string | null>(null)
  const [unknown, setUnknown] = useState<{ bomId: string; input: BomEffectivityInput } | null>(null)
  const locked = mutation.isPending || Boolean(unknown)
  const dirty = Boolean(base) && (from !== (base?.effectiveFrom ?? '') || to !== (base?.effectiveTo ?? '') || Boolean(reason))
  const editable = current.data?.bomStatus === 'draft' ? role === 'editor' || role === 'owner'
    : current.data?.bomStatus === 'approved' && role === 'owner'
  function load(value: BomEffectivity) { setBase(value); setFrom(value.effectiveFrom ?? ''); setTo(value.effectiveTo ?? ''); setReason('') }
  async function save(event: FormEvent) {
    event.preventDefault()
    const problem = validBomPeriod(from, to)
    if (!unknown && (problem || !reason.trim() || !base)) { setMessage(problem ?? t('Load the current period and enter a reason.')); return }
    const command = unknown ?? { bomId, input: { effectiveFrom: from || null, effectiveTo: to || null,
      expectedPeriodVersion: base!.periodVersion, reason: reason.trim(), requestId: crypto.randomUUID() } }
    setMessage(null)
    try { const result = await mutation.mutateAsync(command); setUnknown(null); load(result); setMessage(t('Effective period saved.')) }
    catch (error) {
      const status = error && typeof error === 'object' && 'httpStatus' in error ? Number(error.httpStatus) : 0
      if (!status || status >= 500) setUnknown(command)
      else { setUnknown(null); void current.refetch() }
      setMessage(errorMessage(error, 'Failed to change the effective period.'))
    }
  }
  return <section aria-label={t('BOM effective periods')} data-span="row" className="ui-ruled ui-ruled--roomy">
    <h3>{t('Effective periods')}</h3>
    <label>{t('Revision')} <select value={bomId} disabled={locked || dirty} onChange={(event) => {
      setBomId(event.target.value); setBase(null); setFrom(''); setTo(''); setReason(''); setMessage(null); mutation.reset()
    }}><option value="">{t('Choose a revision')}</option>{boms.map((bom) => <option key={bom.bomId} value={bom.bomId}>
      {bom.bomName} · v{bom.bomVersion} · {nameOf('bomStatus', bom.bomStatus.replace('_', ' '))}</option>)}</select></label>
    {current.isLoading && <p>{t('Loading effective period...')}</p>}
    {current.isError && <p role="alert">{errorMessage(current.error, 'Failed to load the effective period.')}</p>}
    {members.isError && <p role="alert">{errorMessage(members.error, 'Failed to check your project role.')}</p>}
    {current.data && <>
      <p>{t('Current period: {period}', { period: showPeriod(current.data.effectiveFrom, current.data.effectiveTo) })}</p>
      <p>{t('Boundaries include the selected day. Leave a boundary empty for no limit.')}</p>
      {editable ? <form onSubmit={(event) => void save(event)} className="ui-form ui-form--wide">
        <button type="button" disabled={locked} onClick={() => { load(current.data!); setMessage(null); mutation.reset() }}>
          {dirty ? t('Discard edits and load current period') : t('Load current period to edit')}</button>
        {base && <>
          <label>{t('Effective from')} <input type="date" min="0001-01-01" max="9999-12-31" value={from} disabled={locked} onChange={(event) => setFrom(event.target.value)} /></label>
          <label>{t('Effective to')} <input type="date" min="0001-01-01" max="9999-12-31" value={to} disabled={locked} onChange={(event) => setTo(event.target.value)} /></label>
          <label>{t('Period change reason *')} <textarea required maxLength={1000} value={reason} disabled={locked} onChange={(event) => setReason(event.target.value)} /></label>
          <button type="submit" disabled={mutation.isPending}>{mutation.isPending ? t('Saving period...') : unknown ? t('Retry the same period change') : t('Save effective period')}</button>
        </>}
      </form> : <p>{t('Draft dates can be edited by an editor or owner; approved dates require the project owner. Pending and retired periods are fixed.')}</p>}
      <h4>{t('Period changes (latest 50)')}</h4>
      {current.data.history.length === 0 && <p>{t('No period changes recorded.')}</p>}
      <ol>{current.data.history.map((change) => <li key={change.changeId}>
        <div>{new Date(change.changedAt).toLocaleString(dateLocale())} · {change.changedBy}: {change.reason}</div>
        <div>{showPeriod(change.previousEffectiveFrom, change.previousEffectiveTo)} → {showPeriod(change.effectiveFrom, change.effectiveTo)}</div>
      </li>)}</ol>
    </>}
    {message && <p role={mutation.isError ? 'alert' : 'status'}>{message}</p>}
    {unknown && <p role="alert">{t('The result is unconfirmed. Retry the same period change before editing or selecting another revision.')}</p>}
    <BomEffectivePreview projectId={projectId} boms={boms} />
  </section>
}
