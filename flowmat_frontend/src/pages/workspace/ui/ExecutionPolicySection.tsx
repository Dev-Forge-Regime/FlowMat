import { useState, type FormEvent } from 'react'
import { useExecutionPolicyQuery, useSaveExecutionPolicyMutation } from '../../../entities/workflow/api/useExecutionPolicy'
import {
  DEFAULT_POLICY_FORM,
  policyForm,
  policyPayload,
  policySummary,
  type PolicyForm,
} from '../../../entities/workflow/model/executionPolicyModel'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { formKey, formSaved, trackSaving, useKeptForm } from '../model/unsavedForms'
import { UnsavedNotice } from './UnsavedNotice'
import { t } from '../../../shared/i18n/t'

type PolicyDraft = PolicyForm & { expectedVersion: number }

/**
 * A node's execution policy (docs/domain/flow-run-execution-policy.md EP13): how long a step may run, how often and how
 * soon it is retried, and how many run at once. Saved policies reach new runs once a revision is published (EP3).
 */
export function ExecutionPolicySection({ processId }: { processId: string }) {
  const query = useExecutionPolicyQuery(processId)
  const save = useSaveExecutionPolicyMutation(processId)
  const key = formKey(processId, 'policy')
  const { form, restored, open, change, close } = useKeptForm<PolicyDraft>(key)
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)
  const policy = query.data
  const failure = problem ?? (save.isError ? errorMessage(save.error) : query.isError ? errorMessage(query.error) : null)

  async function send(next: PolicyForm) {
    if (!policy || !form) return
    const payload = policyPayload(next, form.expectedVersion)
    setProblem(payload.error)
    if (!payload.input) return
    try {
      const policyNow = await trackSaving(save.mutateAsync(payload.input))
      if (next === form) formSaved<PolicyDraft>(key, form, (typed) => ({ ...typed, expectedVersion: policyNow.version }))
      else close()
      setSaved(true)
    } catch {
      // Said below the form, from the mutation.
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (form) void send(form)
  }

  const set = (patch: Partial<PolicyForm>) => change((current) => ({ ...current, ...patch }))

  return (
    <section aria-label={t('Execution policy')} className="inspector__section ui-detail">
      <h4 className="ui-bar--flush">{t('Execution policy')}</h4>
      {query.isPending && <p>{t('Loading...')}</p>}
      {policy && !form && (
        <>
          <p role="status" className="ui-para">{policySummary(policy)}</p>
          <button type="button" onClick={() => {
            open({ ...policyForm(policy), expectedVersion: policy.version })
            setProblem(null)
            setSaved(false)
            save.reset()
          }}>{t('Edit policy')}</button>
        </>
      )}
      {saved && !form && (
        <p className="inspector-hint ui-follow">{t('Saved. New runs follow it once a revision is published.')}</p>
      )}
      {form && (
        <form aria-label={t('Edit execution policy')} onSubmit={submit} className="ui-grid">
          {restored && <UnsavedNotice onDiscard={() => { close(); setProblem(null) }} />}
          <label className="ui-field"><span>{t('Time limit (s)')}</span>
            <input inputMode="numeric" value={form.timeoutSeconds} placeholder={t('none')} onChange={(event) => set({ timeoutSeconds: event.target.value })} />
          </label>
          <label className="ui-field"><span>{t('Retries')}</span>
            <input inputMode="numeric" value={form.retryLimit} placeholder="3" onChange={(event) => set({ retryLimit: event.target.value })} />
          </label>
          <label className="ui-field"><span>{t('Retry delay (s)')}</span>
            <input inputMode="numeric" value={form.retryDelaySeconds} placeholder="0" onChange={(event) => set({ retryDelaySeconds: event.target.value })} />
          </label>
          <label className="ui-field"><span>{t('Delay growth')}</span>
            <select value={form.retryBackoff} onChange={(event) => set({
              retryBackoff: event.target.value as PolicyForm['retryBackoff'],
              ...(event.target.value === 'exponential' ? {} : { maxRetryDelaySeconds: '' }),
            })}>
              <option value="">{t('Default (same each time)')}</option>
              <option value="fixed">{t('Same each time')}</option>
              <option value="exponential">{t('Doubling')}</option>
            </select>
          </label>
          {form.retryBackoff === 'exponential' && (
            <label className="ui-field"><span>{t('Delay cap (s)')}</span>
              <input inputMode="numeric" value={form.maxRetryDelaySeconds} placeholder={t('none')}
                onChange={(event) => set({ maxRetryDelaySeconds: event.target.value })} />
            </label>
          )}
          <label className="ui-field"><span>{t('At most at once')}</span>
            <input inputMode="numeric" value={form.concurrencyLimit} placeholder={t('no limit')} onChange={(event) => set({ concurrencyLimit: event.target.value })} />
          </label>
          <p className="inspector-hint ui-flush">
            {t('Empty uses the default. Manual runs and production runs do not follow it; new runs follow it once a revision is published.')}
          </p>
          <div className="ui-control-row">
            <button type="submit" disabled={save.isPending}>{save.isPending ? t('Saving...') : t('Save policy')}</button>
            <button type="button" disabled={save.isPending} onClick={() => void send(DEFAULT_POLICY_FORM)}>{t('Use defaults')}</button>
            <button type="button" onClick={() => { close(); setProblem(null) }}>{t('Cancel')}</button>
          </div>
        </form>
      )}
      {failure && <p role="alert" className="ui-danger ui-follow">{failure}</p>}
    </section>
  )
}
