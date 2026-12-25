import { dateLocale } from '../../../shared/lib/dateLocale'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { usePlanConfirmMutation, usePlanPreviewMutation, type PlanRequirement, type PlanTarget } from '../../../entities/production/api/usePlanPreview'
import { getWorkflowNodeDefinition } from '../../../entities/workflow/model/nodeCatalog'
import type { WorkflowCanvasViewModel } from '../../../entities/workflow/model/types'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { usePlanTraceStore } from '../model/planTrace'
import { PlanActuals } from './PlanActuals'
import { t } from '../../../shared/i18n/t'
import { currentLanguage } from '../../../shared/i18n/language'
import { planLimitText } from '../model/koreanPlaces'

interface Props {
  canvas: WorkflowCanvasViewModel
  nameOf(processId: string): string
}

const amount = (value: number | null | undefined) => value == null ? '' : String(Number(value.toFixed(4)))
/** Energy and water are drawn as used, not kept in stock (ADR-046). */
const notStocked = (row: PlanRequirement) => row.resourceType === 'energy' || row.resourceType === 'water'
const titleCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const unknownCosts = (plan: { costs?: { unknown: number }[] }) => (plan.costs ?? []).reduce((sum, cost) => sum + cost.unknown, 0)
const at = (iso: string) => new Date(iso).toLocaleString(dateLocale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/**
 * Planning from a target in the editor (docs/status/ROADMAP-2026-11-23.md §8 week 3, ADR-043): pick an output and a
 * quantity, and see what each start needs against stock, what can be made now, each step's time and what limits the
 * plan. Choosing a material lights its path on the canvas. The plan reads the published revision, not the drawing.
 * Below, the confirmed plans compare with what their finished runs did (docs/domain/plan-vs-actual.md).
 */
export function PlanPanel({ canvas, nameOf }: Props) {
  const outputs = useMemo(() => {
    const leaving = new Set(canvas.edges.map((edge) => edge.fromIoId).filter(Boolean))
    const all = canvas.nodes.flatMap((node) => node.outputs.map((port) => ({ node, port })))
    // The last output nothing continues from comes first: usually the product.
    return [...all.filter(({ port }) => !leaving.has(port.processIoId)).reverse(), ...all.filter(({ port }) => leaving.has(port.processIoId))]
  }, [canvas.nodes, canvas.edges])
  const [portId, setPortId] = useState(outputs[0]?.port.processIoId ?? '')
  const [quantity, setQuantity] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const preview = usePlanPreviewMutation(canvas.workflow.workflowId)
  const confirm = usePlanConfirmMutation(canvas.workflow.workflowId)
  const [planned, setPlanned] = useState<PlanTarget | null>(null)
  const [supplier, setSupplier] = useState('')
  // One key per plan seen: sending the same confirmation again after a lost reply makes nothing twice.
  const [requestId, setRequestId] = useState('')
  const setTraced = usePlanTraceStore((s) => s.setTraced)
  const plan = preview.data
  const unit = outputs.find(({ port }) => port.processIoId === portId)?.port.unit ?? ''
  useEffect(() => () => setTraced([]), [setTraced])

  function submit(event: FormEvent) {
    event.preventDefault()
    // 1,000 as people write it, not only 1000.
    const typed = quantity.trim()
    const target = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(typed) ? typed.replace(/,/g, '') : typed)
    if (!portId) return setProblem(t('Add an output port to plan for.'))
    if (!quantity.trim() || !Number.isFinite(target) || target <= 0) return setProblem(t('The target must be more than 0.'))
    setProblem(null)
    setChosen(null)
    setTraced([])
    confirm.reset()
    const next = { processIoId: portId, quantity: target, unit: unit || null }
    setPlanned(next)
    setRequestId(`plan-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`)
    preview.mutate(next)
  }

  function choose(row: PlanRequirement) {
    setChosen(row.at)
    setTraced(row.trace.map((step) => step.processId).filter((id): id is string => Boolean(id)))
  }

  const bottleneck = plan?.limits.find((limit) => limit.kind === 'equipment-time')
  const short = plan?.requirements.some((row) => (row.shortage ?? 0) > 0) ?? false
  // A step that works but has no time counts as taking none, so the finish the server gives would be too early.
  const untimed = plan?.nodes.some((node) => node.minutes == null
    && ['process', 'equipment'].includes(getWorkflowNodeDefinition(canvas.nodeMap[node.processId]?.nodeType).nodeType)) ?? false
  const failure = problem ?? (preview.isError ? errorMessage(preview.error) : confirm.isError ? errorMessage(confirm.error) : null)

  function confirmPlan() {
    if (!plan || !planned) return
    if (short && !supplier.trim()) return setProblem(t('Name the supplier for the draft purchase order of the shortages.'))
    setProblem(null)
    confirm.mutate({ target: planned, basis: plan.basis, requestId, supplierName: supplier.trim() || null })
  }

  return (
    <section aria-label={t('Plan the flow')} className="ws-plan">
      <form onSubmit={submit} className="ui-toolbar-end">
        <label className="ui-field"><span>{t('Output')}</span>
          <select value={portId} onChange={(event) => setPortId(event.target.value)}>
            {outputs.map(({ node, port }) => (
              <option key={port.processIoId} value={port.processIoId}>{node.name} · {port.name || port.processIoId}</option>
            ))}
          </select>
        </label>
        <label className="ui-field"><span>{t('Target')}</span>
          <input inputMode="decimal" value={quantity} placeholder={unit ? t('quantity in {unit}', { unit }) : t('quantity')}
            onChange={(event) => setQuantity(event.target.value)} />
        </label>
        <button type="submit" disabled={preview.isPending}>{preview.isPending ? t('Planning...') : t('Plan')}</button>
      </form>
      <p className="inspector-hint ui-follow--snug">{t('Plans use the published revision. Nothing is reserved.')}</p>
      {failure && <p role="alert" className="ui-danger">{failure}</p>}
      {plan && (
        <div className="ws-plan__result ui-follow">
          {plan.buildable != null && <p className="ui-tight">{t('Can make {count} now', { count: `${amount(plan.buildable)} ${plan.targetUnit ?? ''}`.trim() })}</p>}
          {bottleneck?.processId && <p className="ui-tight">{t('Bottleneck: {name}', { name: nameOf(bottleneck.processId) })}</p>}
          {untimed ? <p className="ui-tight">{t('No finish time: some steps have no time set')}</p>
            : plan.finishAt && <p className="ui-tight">{t('Finishes {at} if started now', { at: at(plan.finishAt) })}</p>}
          {!plan.feasible && <p role="alert">{t('This graph cannot bring the target as planned.')}</p>}
          <table aria-label={t('Planned materials')}>
            <thead><tr><th align="left">{t('Material')}</th><th align="right">{t('Needed')}</th><th align="right">{t('In stock')}</th><th align="right">{t('Short')}</th><th align="right">{t('Cost')}</th></tr></thead>
            <tbody>
              {plan.requirements.map((row) => (
                <tr key={row.at} aria-label={row.itemName ?? nameOf(row.processId)} onClick={() => choose(row)}
                  style={{ cursor: 'pointer', background: chosen === row.at ? '#eff6ff' : undefined }}>
                  <td>{row.itemName ?? nameOf(row.processId)}</td>
                  <td align="right">{amount(row.needed)} {row.unit}</td>
                  <td align="right">{row.available == null ? '—' : `${amount(row.available)} ${row.unit ?? ''}`}</td>
                  <td align="right" className={row.shortage && !notStocked(row) ? 'ws-plan__short' : undefined}>{notStocked(row) ? t('not stocked') : row.shortage ? t('{amount} short', { amount: `${amount(row.shortage)} ${row.unit ?? ''}` }) : t('enough')}</td>
                  <td align="right">{row.cost == null ? '—' : amount(row.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(plan.resources?.length || plan.totalCost != null) && (
            <p aria-label={t('Resources and cost')} className="ui-follow--snug">
              {(plan.resources ?? []).map((resource) => `${t(titleCase(resource.resourceType))} ${amount(resource.needed)} ${resource.unit ?? ''}`).join(' · ')}
              {plan.resources?.length ? ' · ' : ''}{t('Cost {amount}', { amount: amount(plan.totalCost ?? 0) })}
              {unknownCosts(plan) > 0 ? t(' ({count} without a unit cost)', { count: unknownCosts(plan) }) : ''}
            </p>
          )}
          <ul aria-label={t('Steps')} className="ui-list ui-follow">
            {plan.nodes.filter((node) => node.batches != null || node.minutes != null).map((node) => (
              <li key={node.processId}>
                {nameOf(node.processId)}: {node.batches != null ? t('{count} batches', { count: amount(node.batches) }) : `${amount(node.through)} ${node.unit ?? ''}`}
                {node.minutes != null ? t(', {count} min', { count: amount(node.minutes) }) : ''}
                {node.minutes != null && node.startAt && node.endAt ? ` (${at(node.startAt)} – ${at(node.endAt)})` : ''}
              </li>
            ))}
          </ul>
          {plan.limits.length > 0 && (
            <ul aria-label={t('Limits')} className="ui-list ui-follow">
              {plan.limits.map((limit, index) => <li key={index}>{(currentLanguage() === 'ko' && planLimitText(limit, plan, nameOf)) || translateServerMessage(limit.message)}</li>)}
            </ul>
          )}
          {plan.assumptions.some((assumption) => assumption.kind === 'loop') && (
            <ul aria-label={t('Loops')} className="ui-list ui-follow">
              {plan.assumptions.filter((assumption) => assumption.kind === 'loop').map((assumption) => (
                <li key={assumption.at}>{nameOf(assumption.at)}: {translateServerMessage(assumption.value)}</li>
              ))}
            </ul>
          )}
          {plan.feasible && !confirm.data && (
            <div className="ui-toolbar-end ui-follow">
              {short && (
                <label className="ui-field"><span>{t('Supplier for the shortages')}</span>
                  <input value={supplier} onChange={(event) => setSupplier(event.target.value)} />
                </label>
              )}
              <button type="button" disabled={confirm.isPending} onClick={confirmPlan}>
                {confirm.isPending ? t('Confirming...') : t('Confirm plan')}
              </button>
            </div>
          )}
          {confirm.data && (
            <p role="status" className="ui-follow">
              {confirm.data.purchaseOrderIds.length > 0
                ? t('Draft work order made with a draft purchase order for the shortages.') : t('Draft work order made.')}
              {' '}<a href={`/projects/${canvas.workflow.projectId}/runs`}>{t('Open work orders')}</a>
            </p>
          )}
        </div>
      )}
      <PlanActuals workflowId={canvas.workflow.workflowId} nameOf={nameOf} />
    </section>
  )
}
