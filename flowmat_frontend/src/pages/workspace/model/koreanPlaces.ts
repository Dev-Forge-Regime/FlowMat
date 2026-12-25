import type { WorkflowValidationIssue } from '../../../entities/workflow/api/useWorkflowValidationQuery'
import type { WorkflowCanvasViewModel } from '../../../entities/workflow/model/types'
import type { PlanLimit, PlanPreview } from '../../../entities/production/api/usePlanPreview'
import { t } from '../../../shared/i18n/t'

/**
 * Where an issue is, by the names on the canvas: "Mix / Raw milk" for a port, "Mix → Fill" for a connection, "Mix" for a
 * step. The server's message names the same places by their ids, which mean nothing to the person reading it.
 */
export function issuePlace(issue: WorkflowValidationIssue, canvas: Pick<WorkflowCanvasViewModel, 'edges' | 'portMap'>,
  nameOf: (processId: string) => string): string | null {
  if (issue.connectionId) {
    const edge = canvas.edges.find((candidate) => candidate.id === issue.connectionId)
    if (edge) return `${nameOf(edge.source)} → ${nameOf(edge.target)}`
  }
  if (issue.ioId) {
    const port = canvas.portMap[issue.ioId]
    if (port) return `${nameOf(port.processId)} / ${port.name || port.processIoId}`
  }
  // A cycle names no single target: the processes on it.
  const onCycle = issue.code === 'CYCLE' ? issue.evidence?.processIds : null
  if (Array.isArray(onCycle)) return onCycle.map((id) => nameOf(String(id))).join(', ')
  return issue.processId ? nameOf(issue.processId) : null
}

const amount = (value: number | null | undefined) => (value == null ? '' : String(Number(value.toFixed(4))))

/**
 * A plan limit in words built from the plan itself, for a language the server does not write: a shortage from its material
 * row, the longest equipment step from its step. Null for the other kinds, whose server message is shown.
 */
export function planLimitText(limit: PlanLimit, plan: Pick<PlanPreview, 'requirements' | 'nodes'>,
  nameOf: (processId: string) => string): string | null {
  if (limit.kind === 'stock') {
    const row = plan.requirements.find((candidate) => candidate.at === limit.at)
    if (!row || row.shortage == null) return null
    return t('{item} is short by {amount}.', { item: row.itemName ?? nameOf(row.processId), amount: `${amount(row.shortage)} ${row.unit ?? ''}`.trim() })
  }
  if (limit.kind === 'equipment-time' && limit.processId) {
    const node = plan.nodes.find((candidate) => candidate.processId === limit.processId)
    if (!node || node.minutes == null) return null
    return t('The longest equipment step is {step}: {minutes} minutes.', { step: nameOf(limit.processId), minutes: amount(node.minutes) })
  }
  return null
}
