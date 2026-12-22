import { describe, expect, it } from 'vitest'
import type { KernelIssue, KernelValidation } from '../../../shared/lib/flowKernel'
import type { WorkflowCanvasViewModel } from '../../../entities/workflow/model/types'
import { loopMarks, NO_LOOPS } from './loopMarks'

const link = (connectionId: string, fromProcessId: string, toProcessId: string) => ({ connectionId, fromProcessId, toProcessId })
const canvas = {
  nodes: ['in', 'ask', 'gate', 'out'].map((processId) => ({ processId })),
  edges: [link('c1', 'in', 'ask'), link('c2', 'ask', 'gate'), link('c3', 'gate', 'out'), link('c4', 'gate', 'ask')],
} as unknown as WorkflowCanvasViewModel
const report = (issues: Partial<KernelIssue>[]) => ({ errors: 0, warnings: issues.length, issues }) as KernelValidation

describe('loop marks on the canvas', () => {
  it('marks what is on the loop and says the passes where it is entered', () => {
    expect(loopMarks(canvas, report([]))).toEqual({ processes: { ask: 10, gate: null }, connections: { c2: true, c4: true } })
  })

  it('says no number of passes for a loop that cannot run or before the check', () => {
    const blocked = report([{ code: 'CYCLE', evidence: { processIds: ['ask', 'gate'] } }])
    expect(loopMarks(canvas, blocked).processes).toEqual({ ask: null, gate: null })
    expect(loopMarks(canvas, null).processes).toEqual({ ask: null, gate: null })
  })

  it('marks nothing without a loop', () => {
    expect(loopMarks({ ...canvas, edges: canvas.edges.slice(0, 3) }, report([]))).toBe(NO_LOOPS)
  })
})
