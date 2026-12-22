import { create } from 'zustand'
import type { KernelValidation } from '../../../shared/lib/flowKernel'
import { flowLoops, LOOP_PASSES } from '../../../entities/workflow/model/flowLoops'
import type { WorkflowCanvasViewModel } from '../../../entities/workflow/model/types'

/** What the canvas shows of its loops (docs/architecture/adr/ADR-086-executor-flow-loops.md decision 7). */
export interface LoopMarks {
  /** Each process on a loop: how many passes it makes where a loop that can run is entered, else null. */
  processes: Record<string, number | null>
  /** The connections on loops. */
  connections: Record<string, true>
}

export const NO_LOOPS: LoopMarks = { processes: {}, connections: {} }

/** The loops as drawn. One the check says cannot run (CYCLE) is marked as a loop, without a number of passes. */
export function loopMarks(canvas: Pick<WorkflowCanvasViewModel, 'nodes' | 'edges'>, report: KernelValidation | null): LoopMarks {
  const loops = flowLoops(canvas.nodes.map((node) => node.processId), canvas.edges)
  if (loops.length === 0) return NO_LOOPS
  const blocked = new Set((report?.issues ?? []).flatMap((issue) =>
    issue.code === 'CYCLE' && Array.isArray(issue.evidence?.processIds) ? issue.evidence.processIds as unknown[] : []))
  const marks: LoopMarks = { processes: {}, connections: {} }
  for (const loop of loops) {
    for (const id of loop.processIds) marks.processes[id] = null
    for (const id of loop.connectionIds) marks.connections[id] = true
    // Without the check there is no saying whether it can run.
    if (report && !loop.processIds.some((id) => blocked.has(id))) marks.processes[loop.head] = LOOP_PASSES
  }
  return marks
}

/** The loops the canvas marks, set by the workspace page. */
export const useLoopMarksStore = create<{ marks: LoopMarks; setMarks(marks: LoopMarks): void }>((set) => ({
  marks: NO_LOOPS,
  setMarks: (marks) => set({ marks }),
}))
