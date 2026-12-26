import { dateLocale } from '../../../shared/lib/dateLocale'
import { InstructionAttachmentsPanel } from '../../inventory/ui/InstructionAttachmentsPanel'
import { useState } from 'react'
import { useRunInstructionMutations, useRunInstructionQuery } from '../../../entities/production/api/useWorkInstructions'
import { useNonconformitiesQuery, useNonconformityMutations } from '../../../entities/quality/api/useNonconformities'
import { errorMessage } from '../../../shared/lib/errorMessage'
import {
  finishNote, inspectionText, limitText, ncrForValue, personDecides, outOfLimitsNcrDescription, progressText, suggestedNcrTitle, undoneLine,
} from '../../inventory/model/workInstructionModel'
import { nameOf, t } from '../../../shared/i18n/t'

/**
 * The run's work instruction checklist (docs/domain/work-instruction.md): the released steps of the run's product, each
 * confirmed by an operator (with its value where the step records one). Hidden when the product has no instruction.
 * A value outside its step's limits, or an inspection the confirmation recorded that failed, offers a nonconformity about
 * the run (R8), or names the one already raised.
 */
export function RunInstructionChecklist({ projectId, runId }: { projectId: string; runId: string }) {
  const query = useRunInstructionQuery(runId)
  const { check, uncheck } = useRunInstructionMutations(runId)
  const [values, setValues] = useState<Record<string, string>>({})
  // pass or fail per step that follows a standard without limits (R10).
  const [results, setResults] = useState<Record<string, 'pass' | 'fail' | ''>>({})
  const checklist = query.data
  // The run's nonconformities are only fetched once a value lies outside its limits or a recorded inspection failed.
  const wrong = checklist?.checks.some((one) => one.outOfLimits || one.inspectionResult === 'fail') ?? false
  const ncrsQuery = useNonconformitiesQuery(wrong ? projectId : '', { productionRunId: runId })
  const { create: raiseNcr } = useNonconformityMutations(projectId)
  if (!checklist?.instruction) return null
  const instruction = checklist.instruction
  const done = new Map(checklist.checks.map((one) => [one.stepId, one]))
  const failure = check.isError ? check.error : uncheck.isError ? uncheck.error : raiseNcr.isError ? raiseNcr.error : null

  return (
    <section aria-label={t('Work instruction')} className="ui-panel ui-panel--snug ui-detail">
      <h4 className="ui-mb4">{t('Work instruction')} · {instruction.title} <code>v{instruction.revisionNo}</code></h4>
      <p role="status" className="ui-mb6 ui-small" style={{ color: checklist.complete ? 'var(--success)' : 'var(--warning)' }}>
        {progressText(checklist)}
      </p>
      {instruction.documentUrl && <a href={instruction.documentUrl} target="_blank" rel="noreferrer" className="ui-small">{t('Open document')}</a>}
      {instruction.body && <p className="ui-preserve ui-small">{instruction.body}</p>}
      <InstructionAttachmentsPanel key={instruction.instructionId} projectId={projectId} instructionId={instruction.instructionId} />
      <ol aria-label={t('Instruction steps')} className="ui-numbered ui-flush ui-stack--snug ui-small">
        {instruction.steps.map((step) => {
          const confirmed = done.get(step.stepId)
          return (
            <li key={step.stepId}>
              <span style={{ textDecoration: confirmed ? 'line-through' : undefined }}>{step.text}</span>
              {!step.required && <span className="inspector-hint"> {t('(optional)')}</span>}
              {step.processName && <span className="inspector-hint"> · {t('at {process}', { process: step.processName })}</span>}
              {confirmed ? (
                <span className="ui-aside ui-success">
                  ✓ {confirmed.value && `${step.valueLabel ?? 'value'} ${confirmed.value} `}
                  {confirmed.outOfLimits && <span className="ui-danger ui-strong">({t('outside {limit}', { limit: limitText(step) })}) </span>}
                  {inspectionText(confirmed) && (
                    <span style={{ color: confirmed.inspectionResult === 'fail' ? 'var(--danger)' : undefined }}>{inspectionText(confirmed)} </span>
                  )}
                  {(() => {
                    const title = suggestedNcrTitle(step, confirmed)
                    if (!title) return null
                    const raised = ncrForValue(ncrsQuery.data ?? [], runId, title)
                    return raised ? (
                      <span className="ui-danger">{raised.ncrNo} </span>
                    ) : (
                      <button type="button" data-act="lead" disabled={raiseNcr.isPending || !ncrsQuery.isSuccess}
                        onClick={() => raiseNcr.mutate({
                          title, description: outOfLimitsNcrDescription(instruction, step, confirmed), severity: null, defectLogIds: [],
                          itemId: instruction.itemId, productionRunId: runId,
                        })}>{t('Raise NCR')}</button>
                    )
                  })()}
                  {confirmed.value && '· '}{confirmed.checkedBy} ·{' '}
                  {new Date(confirmed.checkedAt).toLocaleString(dateLocale(), { dateStyle: 'short', timeStyle: 'short' })}
                  {checklist.open && (
                    <button type="button" data-act="inline" disabled={uncheck.isPending}
                      onClick={() => uncheck.mutate(step.stepId)}>{t('Undo')}</button>
                  )}
                </span>
              ) : checklist.open && (
                <span className="ui-aside">
                  {step.recordsValue && (
                    <input aria-label={step.valueLabel ?? t('Value for step {stepNo}', { stepNo: step.stepNo })} value={values[step.stepId] ?? ''} maxLength={200}
                      data-width="short" data-gap="after" onChange={(event) => setValues({ ...values, [step.stepId]: event.target.value })} />
                  )}
                  {limitText(step) && <span className="inspector-hint ui-gap-after">{limitText(step)}</span>}
                  {personDecides(step) && (
                    <select aria-label={t('Result for step {stepNo}', { stepNo: step.stepNo })} value={results[step.stepId] ?? ''} data-gap="after"
                      onChange={(event) => setResults({ ...results, [step.stepId]: event.target.value as 'pass' | 'fail' | '' })}>
                      <option value="">{step.standardName ?? t('Result')}…</option>
                      <option value="pass">{nameOf('checkResult', 'Pass')}</option>
                      <option value="fail">{nameOf('checkResult', 'Fail')}</option>
                    </select>
                  )}
                  <button type="button" data-act="tiny" disabled={check.isPending || (personDecides(step) && !results[step.stepId])}
                    onClick={() => check.mutate({
                      stepId: step.stepId, value: values[step.stepId]?.trim() || null, note: null, result: results[step.stepId] || null,
                    })}>{t('Done')}</button>
                </span>
              )}
            </li>
          )
        })}
      </ol>
      {checklist.undone.length > 0 && (
        <details className="ui-follow--snug ui-caption">
          <summary>{t('Undone confirmations')} ({checklist.undone.length})</summary>
          <ul aria-label={t('Undone confirmations')} className="ui-list ui-under">
            {checklist.undone.map((entry) => <li key={`${entry.stepId}-${entry.undoneAt}`}>{undoneLine(entry)}</li>)}
          </ul>
        </details>
      )}
      {failure && <p role="alert" className="ui-danger ui-caption">{errorMessage(failure)}</p>}
    </section>
  )
}

/** A reminder next to Finish while required steps are unconfirmed; the server refuses Finish when the instruction blocks it. */
export function ChecklistFinishNote({ runId }: { runId: string }) {
  const checklist = useRunInstructionQuery(runId).data
  const note = checklist ? finishNote(checklist) : null
  if (!note) return null
  return <p role="note" className="ui-caption ui-flush" style={{ color: checklist?.instruction?.blocksFinish ? 'var(--danger)' : 'var(--warning)' }}>{note}</p>
}
