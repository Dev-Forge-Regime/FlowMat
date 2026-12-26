import { useId, useState, type FormEvent } from 'react'
import { useProjectRole } from '../../../entities/project/api/useProjectRole'
import { useNodeExecutors, useProcessExecutor, useSaveProcessExecutor, type ExecutorSetting }
  from '../../../entities/workflow/api/nodeExecutors'
import { t } from '../../../shared/i18n/t'
import { formKey, formSaved, trackSaving, useKeptForm } from '../model/unsavedForms'
import { UnsavedNotice } from './UnsavedNotice'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { inUse, readDraft, settingText, toDraft, type SettingsDraft } from '../model/executorSettings'

/** The draft, and the version of the stored settings it was started from. */
interface Editing { draft: SettingsDraft; version: number }

/**
 * The settings of the node's executor, drawn from what the executor describes (ADR-096). Nothing is shown for a node
 * without an executor, or with one that describes no settings. Saving changes the draft only: published revisions and
 * their runs keep the settings they were published with.
 */
export function ExecutorSettingsSection({ processId, projectId }: { processId: string; projectId: string }) {
  const role = useProjectRole(projectId)
  const mayEdit = role === 'owner' || role === 'editor'
  const current = useProcessExecutor(processId)
  const descriptors = useNodeExecutors()
  const save = useSaveProcessExecutor(processId)
  const key = formKey(processId, 'executor')
  const { form: editing, restored, open, change: changeEditing, close: closeEditing } = useKeptForm<Editing>(key)
  const [problems, setProblems] = useState<Record<string, string>>({})
  const [problem, setProblem] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const executor = current.data
  const descriptor = (descriptors.data ?? []).find((one) => one.executorId === executor?.executorId)
  const settings = descriptor?.settings ?? []
  if (!executor?.executorId || !descriptor || settings.length === 0) return null

  const config = executor.config ?? {}
  const packConfig = executor.packDefault?.config
  const changedByOthers = editing !== null && editing.version !== executor.version

  function start(from: Record<string, unknown>) {
    setProblem(null); setProblems({}); setSaved(false)
    open({ draft: toDraft(settings, from), version: executor!.version })
  }

  function close() {
    closeEditing(); setProblem(null); setProblems({})
  }

  function change(name: string, value: string) {
    changeEditing((now) => ({ ...now, draft: { ...now.draft, [name]: value } }))
    setProblems(({ [name]: _, ...rest }) => rest)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!editing || !executor) return
    setProblem(null)
    const read = readDraft(settings, editing.draft)
    setProblems(read.problems)
    if (Object.keys(read.problems).length > 0) return
    try {
      // The version shown now: after a conflict the person has seen the other change and saves over it on purpose.
      const now = await trackSaving(save.mutateAsync({ executorId: executor.executorId, config: read.config, expectedVersion: executor.version }))
      formSaved<Editing>(key, editing, (typed) => ({ ...typed, version: now.version })); setSaved(true)
    } catch (error) {
      const message = errorMessage(error, t('Could not save the settings.'))
      const raw = (error as { message?: unknown }).message
      const named = typeof raw === 'string' ? /^config\.(\w+)/.exec(raw)?.[1] : undefined
      if (named && settings.some((field) => field.name === named && inUse(field, editing.draft))) {
        setProblems({ [named]: message })
      } else setProblem(message)
    }
  }

  const summary = settings.filter((field) => inUse(field, toDraft(settings, config)))
  return <section aria-label={t('Executor settings')} className="inspector__section ui-detail">
    <h4 className="ui-bar--flush">{t('Executor settings')}</h4>
    <p className="ui-caption ui-dim8">{t(descriptor.title)} <span>{descriptor.executorId}</span></p>
    {!editing && <>
      <dl>
        {summary.map((field) => <div key={field.name} className="ui-flex-row">
          <dt>{t(field.label)}</dt>
          <dd>{settingText(field, config[field.name])}</dd>
        </div>)}
      </dl>
      {mayEdit && <div className="ui-control-row">
        <button type="button" onClick={() => start(config)}>{t('Change settings')}</button>
      </div>}
      {saved && <p role="status">{t('Saved. Publish a revision to use the change in new runs.')}</p>}
    </>}
    {editing && <form aria-label={t('Executor settings form')} onSubmit={submit} className="ui-grid" noValidate>
      {restored && <UnsavedNotice onDiscard={close} />}
      {changedByOthers && <div role="alert">
        <p>{t('Someone else changed these settings while you were editing. What you typed is kept.')}</p>
        <p>{t('Now saved:')} {summary.map((field) => `${t(field.label)} ${settingText(field, config[field.name])}`).join(' · ')}</p>
        <button type="button" onClick={() => start(config)}>{t('Discard mine and use these')}</button>
      </div>}
      {settings.filter((field) => inUse(field, editing.draft)).map((field) => <SettingField key={field.name} field={field}
        value={editing.draft[field.name] ?? ''} problem={problems[field.name]} onChange={(value) => change(field.name, value)} />)}
      <div className="ui-flex-row">
        <button type="submit" disabled={save.isPending || !mayEdit}>
          {changedByOthers ? t('Save over their change') : t('Save settings')}
        </button>
        <button type="button" onClick={close}>{t('Cancel')}</button>
        {packConfig && <button type="button"
          onClick={() => { setProblems({}); changeEditing((now) => ({ ...now, draft: toDraft(settings, packConfig) })) }}>
          {t('Restore pack values')}
        </button>}
      </div>
    </form>}
    {problem && <p role="alert">{problem}</p>}
  </section>
}

function SettingField({ field, value, problem, onChange }: {
  field: ExecutorSetting; value: string; problem: string | undefined; onChange: (value: string) => void
}) {
  const id = useId()
  const problemId = `${id}-problem`
  const shared = { id, value, 'aria-invalid': problem !== undefined, 'aria-describedby': problem ? problemId : undefined }
  return <div className="ui-field ui-field--shrink">
    <label htmlFor={id}>{t(field.label)}</label>
    {field.type === 'CHOICE' && <select {...shared} onChange={(event) => onChange(event.target.value)}>
      <option value="">{field.required ? t('Choose a value') : t('Not set')}</option>
      {field.choices.map((choice) => <option key={choice.value} value={choice.value}>{t(choice.label)}</option>)}
    </select>}
    {field.type === 'JSON' && <textarea {...shared} rows={5} spellCheck={false}
      onChange={(event) => onChange(event.target.value)} />}
    {(field.type === 'INTEGER' || field.type === 'NUMBER') && <input {...shared} inputMode="decimal"
      onChange={(event) => onChange(event.target.value)} />}
    {problem && <p id={problemId} role="alert">{problem}</p>}
  </div>
}
