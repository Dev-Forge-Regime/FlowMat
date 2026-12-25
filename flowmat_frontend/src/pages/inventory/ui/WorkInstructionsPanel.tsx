import { InstructionAttachmentsPanel } from './InstructionAttachmentsPanel'
import { useState, type FormEvent } from 'react'
import {
  useWorkInstructionMutations,
  useWorkInstructionsQuery,
  type WorkInstructionDto,
} from '../../../entities/production/api/useWorkInstructions'
import { useInspectionStandardsQuery } from '../../../entities/quality/api/useInspectionStandards'
import { useWorkflowsQuery } from '../../../entities/workflow/api/useWorkflowsQuery'
import { useWorkflowCanvasQuery } from '../../../entities/workflow/api/useWorkflowCanvasQuery'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { ItemDto } from '../../../shared/types/api'
import { pickableItems } from '../model/itemStatusModel'
import {
  EMPTY_STEP,
  documentUrlProblem,
  followableStandards,
  instructionStatus,
  limitText,
  revisionsByItem,
  shownRevision,
  standardNote,
  standardOptionText,
  stepPayload,
} from '../model/workInstructionModel'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

/**
 * Work instructions per product (docs/domain/work-instruction.md): write a draft revision with numbered steps, release it,
 * and start the next revision from it. Runs of the product work through the released steps.
 */
export function WorkInstructionsPanel({ projectId, items }: { projectId: string; items: ItemDto[] }) {
  const query = useWorkInstructionsQuery(projectId)
  const mutations = useWorkInstructionMutations(projectId)
  const byItem = revisionsByItem(query.data ?? [])
  const [itemId, setItemId] = useState('')
  const [title, setTitle] = useState('')
  const products = pickableItems(items)
  const label = new Map(items.map((item) => [item.itemId, `${item.itemCode} · ${item.itemName}`]))
  const revisions = itemId ? byItem.get(itemId) ?? [] : []
  const shown = shownRevision(revisions)

  function start(event: FormEvent) {
    event.preventDefault()
    mutations.create.mutate({ itemId, title: title.trim() }, { onSuccess: () => setTitle('') })
  }

  return (
    <div className="ui-split ui-split--wide-detail">
      <section>
        <h2>{t('Work instructions')}</h2>
        {query.isError && <p role="alert">{errorMessage(query.error)}</p>}
        <label className="ui-field ui-form--spaced">{t('Product')}
          <select aria-label={t('Product')} value={itemId} onChange={(event) => setItemId(event.target.value)}>
            <option value="">{t('Choose a product')}</option>
            {products.map((item) => (
              <option key={item.itemId} value={item.itemId}>{label.get(item.itemId)} · {instructionStatus(byItem.get(item.itemId) ?? [])}</option>
            ))}
          </select>
        </label>
        {byItem.size === 0
          ? <p className="inspector-hint">{t('No work instructions yet.')}</p>
          : <table aria-label={t('Products with instructions')} data-width="full">
            <tbody>{[...byItem.entries()].map(([id, list]) => (
              <tr key={id} onClick={() => setItemId(id)}
                style={{ borderBottom: '1px solid var(--border)', cursor: 'pointer', background: id === itemId ? 'var(--accent-bg)' : undefined }}>
                <td className="ui-cell">{label.get(id) ?? list[0].itemCode ?? id}</td>
                <td className="ui-cell">{list[0].title}</td>
                <td className="ui-cell">{instructionStatus(list)}</td>
              </tr>
            ))}</tbody>
          </table>}
      </section>

      <section aria-label={t('Instruction')} className="ui-section">
        {!itemId && <p className="inspector-hint">{t('Choose a product to write or read its instruction.')}</p>}
        {itemId && !shown && (
          <form aria-label={t('Start instruction')} onSubmit={start} className="ui-grid">
            <h3 className="ui-flush">{label.get(itemId)}</h3>
            <label className="ui-field">{t('Title')}
              <input value={title} required maxLength={200} onChange={(event) => setTitle(event.target.value)} />
            </label>
            <button type="submit" disabled={mutations.create.isPending}>{t('Start instruction')}</button>
            {mutations.create.isError && <p role="alert">{errorMessage(mutations.create.error)}</p>}
          </form>
        )}
        {shown && <InstructionDetail key={shown.instructionId} instruction={shown} revisions={revisions} projectId={projectId} />}
      </section>
    </div>
  )
}

function InstructionDetail({ instruction, revisions, projectId }: {
  instruction: WorkInstructionDto
  revisions: WorkInstructionDto[]
  projectId: string
}) {
  const mutations = useWorkInstructionMutations(projectId)
  const draft = instruction.status === 'draft'
  const [text, setText] = useState({
    title: instruction.title, body: instruction.body ?? '', documentUrl: instruction.documentUrl ?? '', blocksFinish: instruction.blocksFinish,
  })
  const [step, setStep] = useState(EMPTY_STEP)
  const [problem, setProblem] = useState<string | null>(null)
  // Only a draft adds steps, so only a draft needs the standards it can follow.
  const standardsQuery = useInspectionStandardsQuery(projectId, draft)
  const standards = followableStandards(standardsQuery.data ?? [], instruction.itemId)
  const followed = standards.find((one) => one.standardId === step.standardId)
  // A step can name the process it belongs to (docs/architecture/adr/ADR-011-production-steps.md decision 6).
  const workflowsQuery = useWorkflowsQuery(draft ? projectId : '')
  const [processWorkflowId, setProcessWorkflowId] = useState('')
  const processesQuery = useWorkflowCanvasQuery(processWorkflowId)
  const processes = processesQuery.data?.nodes ?? []
  const released = revisions.find((one) => one.status === 'released')
  const failure = [mutations.update, mutations.addStep, mutations.removeStep, mutations.release, mutations.revise, mutations.remove]
    .find((mutation) => mutation.isError)

  function saveText(event: FormEvent) {
    event.preventDefault()
    const urlProblem = documentUrlProblem(text.documentUrl)
    setProblem(urlProblem)
    if (urlProblem) return
    mutations.update.mutate({
      instructionId: instruction.instructionId, title: text.title.trim(), body: text.body.trim() || null,
      documentUrl: text.documentUrl.trim() || null, blocksFinish: text.blocksFinish,
    })
  }

  function addStep(event: FormEvent) {
    event.preventDefault()
    const payload = stepPayload(step)
    setProblem(payload.error)
    if (!payload.input) return
    // Clear the form only if nothing was typed while saving, so the next step's text is not lost.
    const sent = step
    mutations.addStep.mutate({ instructionId: instruction.instructionId, ...payload.input }, {
      onSuccess: () => setStep((current) => (current === sent ? EMPTY_STEP : current)),
    })
  }

  return (
    <div className="ui-stack--12">
      <div className="ui-title-row">
        <h3 className="ui-flush">{instruction.title} <code>v{instruction.revisionNo}</code></h3>
        <strong role="status">{nameOf('instructionStatus', instruction.status)}</strong>
      </div>
      <span className="inspector-hint">
        {instructionStatus(revisions)}{released?.releasedBy ? ` · ${t('released by {name}', { name: released.releasedBy })}` : ''}
      </span>

      {draft ? (
        <form aria-label={t('Instruction text')} onSubmit={saveText} className="ui-grid">
          <label className="ui-field">{t('Title')}
            <input value={text.title} required maxLength={200} onChange={(event) => setText({ ...text, title: event.target.value })} />
          </label>
          <label className="ui-field">{t('Instructions')}
            <textarea rows={4} value={text.body} maxLength={20000} onChange={(event) => setText({ ...text, body: event.target.value })} />
          </label>
          <label className="ui-field">{t('Document link')}
            <input value={text.documentUrl} maxLength={500} placeholder={t('https://…')}
              onChange={(event) => setText({ ...text, documentUrl: event.target.value })} />
          </label>
          <label className="ui-small">
            <input type="checkbox" checked={text.blocksFinish} onChange={(event) => setText({ ...text, blocksFinish: event.target.checked })} />
            {' '}{t('Runs cannot finish until the required steps are confirmed')}
          </label>
          <button type="submit" disabled={mutations.update.isPending}>{t('Save text')}</button>
        </form>
      ) : (
        <>
          {instruction.body && <p className="ui-preserve ui-flush">{instruction.body}</p>}
          {instruction.documentUrl && <a href={instruction.documentUrl} target="_blank" rel="noreferrer">{t('Open document')}</a>}
          {instruction.blocksFinish && <span className="inspector-hint">{t('Runs cannot finish until the required steps are confirmed.')}</span>}
        </>
      )}

      <InstructionAttachmentsPanel key={instruction.instructionId} projectId={projectId} instructionId={instruction.instructionId} editable={draft} />
      <ol aria-label={t('Steps')} className="ui-list ui-field">
        {instruction.steps.map((one) => (
          <li key={one.stepId}>
            {one.text}
            {!one.required && <span className="inspector-hint"> {t('(optional)')}</span>}
            {one.processName && <span className="inspector-hint"> · {t('at {process}', { process: one.processName })}</span>}
            {one.recordsValue && <span className="inspector-hint">
              {' '}· {t('records {value}', { value: one.valueLabel ?? t('a value') })}{limitText(one) && ` (${limitText(one)})`}
              {one.standardId && ` · ${t('follows {standard}', { standard: one.standardName ?? t('a standard') })}`}</span>}
            {standardNote(one, draft) && <div role="note" className="ui-warning ui-caption">{standardNote(one, draft)}</div>}
            {draft && (
              <button type="button" data-act="inline" disabled={mutations.removeStep.isPending}
                onClick={() => mutations.removeStep.mutate({ instructionId: instruction.instructionId, stepId: one.stepId })}>{t('Remove')}</button>
            )}
          </li>
        ))}
      </ol>
      {instruction.steps.length === 0 && <p className="inspector-hint">{t('No steps yet.')}</p>}

      {draft && (
        <form aria-label={t('Add step')} onSubmit={addStep} className="ui-grid">
          <label className="ui-field">{t('Step')}
            <input value={step.text} maxLength={500} onChange={(event) => setStep({ ...step, text: event.target.value })} />
          </label>
          <div className="ui-option-row">
            <label><input type="checkbox" checked={step.required} onChange={(event) => setStep({ ...step, required: event.target.checked })} /> {t('Required')}</label>
            <label><input type="checkbox" checked={step.recordsValue}
              onChange={(event) => setStep({ ...step, recordsValue: event.target.checked })} /> {t('Records a value')}</label>
            {step.recordsValue && standards.length > 0 && <label>{t('Limits from')}
              <select value={step.standardId ?? ''} onChange={(event) => setStep({ ...step, standardId: event.target.value })}>
                <option value="">{t('(typed here)')}</option>
                {standards.map((one) => <option key={one.standardId} value={one.standardId}>{standardOptionText(one)}</option>)}
              </select></label>}
            {step.recordsValue && <label>{t('Value label')} <input value={step.valueLabel} maxLength={100}
              placeholder={followed ? `${followed.inspectionType}${followed.unit ? ` ${followed.unit}` : ''}` : t('Oven °C')}
              onChange={(event) => setStep({ ...step, valueLabel: event.target.value })} /></label>}
            {step.recordsValue && !followed && <label>{t('Min')} <input type="number" step="any" value={step.valueMin ?? ''} data-width="compact"
              onChange={(event) => setStep({ ...step, valueMin: event.target.value })} /></label>}
            {step.recordsValue && !followed && <label>{t('Max')} <input type="number" step="any" value={step.valueMax ?? ''} data-width="compact"
              onChange={(event) => setStep({ ...step, valueMax: event.target.value })} /></label>}
          </div>
          <div className="ui-option-row">
            <label>{t('Workflow')} <select aria-label={t('Belongs to workflow')} value={processWorkflowId}
              onChange={(event) => { setProcessWorkflowId(event.target.value); setStep({ ...step, processId: '' }) }}>
              <option value="">{t('(the whole run)')}</option>
              {(workflowsQuery.data ?? []).map((one) => <option key={one.workflowId} value={one.workflowId}>{one.workflowName}</option>)}
            </select></label>
            {processWorkflowId && <label>{t('At process')} <select aria-label={t('Belongs to process')} value={step.processId ?? ''}
              onChange={(event) => setStep({ ...step, processId: event.target.value })}>
              <option value="">{t('(the whole run)')}</option>
              {processes.map((node) => <option key={node.processId} value={node.processId}>{node.name}</option>)}
            </select></label>}
          </div>
          <button type="submit" disabled={mutations.addStep.isPending}>{t('Add step')}</button>
        </form>
      )}

      <div className="ui-wrap-row">
        {draft && <button type="button" disabled={mutations.release.isPending || instruction.steps.length === 0}
          onClick={() => mutations.release.mutate(instruction.instructionId)}>{nameOf('instructionAction', 'Release')}</button>}
        {draft && <button type="button" disabled={mutations.remove.isPending} onClick={() => {
          void askConfirm({ message: t('Delete draft v{revision}?', { revision: instruction.revisionNo }), action: t('Delete draft'), danger: true }).then((yes) => { if (yes) mutations.remove.mutate(instruction.instructionId) })
        }}>{t('Delete draft')}</button>}
        {!draft && <button type="button" disabled={mutations.revise.isPending}
          onClick={() => mutations.revise.mutate(instruction.instructionId)}>{t('New revision')}</button>}
      </div>
      {(problem ?? (failure ? errorMessage(failure.error) : null)) && <p role="alert">{problem ?? errorMessage(failure?.error)}</p>}
    </div>
  )
}
