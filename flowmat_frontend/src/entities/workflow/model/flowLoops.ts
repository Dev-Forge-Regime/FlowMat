/** How many passes a loop makes in a revision that does not say (docs/architecture/adr/ADR-086-executor-flow-loops.md decision 5). */
export const LOOP_PASSES = 10

export interface FlowLoop {
  /** The processes that reach each other, in the order given. */
  processIds: string[]
  /** The connections between them. */
  connectionIds: string[]
  /** Where the loop is entered: its first process a connection from outside leads into, else its first. */
  head: string
}

export interface LoopConnection { connectionId: string; fromProcessId: string; toProcessId: string }

/** The loops of a graph as the server finds them (docs/architecture/adr/ADR-045-closed-loops.md decision 1). */
export function flowLoops(processIds: readonly string[], connections: readonly LoopConnection[]): FlowLoop[] {
  const known = new Set(processIds)
  const usable = connections.filter((one) => known.has(one.fromProcessId) && known.has(one.toProcessId))
  const outgoing = new Map<string, string[]>()
  for (const one of usable) {
    const targets = outgoing.get(one.fromProcessId)
    if (targets) targets.push(one.toProcessId)
    else outgoing.set(one.fromProcessId, [one.toProcessId])
  }
  const reached = new Map<string, Set<string>>()
  const reach = (start: string) => {
    let seen = reached.get(start)
    if (seen) return seen
    seen = new Set<string>()
    const pending = [...outgoing.get(start) ?? []]
    while (pending.length > 0) {
      const next = pending.pop() as string
      if (seen.has(next)) continue
      seen.add(next)
      pending.push(...outgoing.get(next) ?? [])
    }
    reached.set(start, seen)
    return seen
  }
  const placed = new Set<string>()
  const loops: FlowLoop[] = []
  for (const id of processIds) {
    if (placed.has(id) || !reach(id).has(id)) continue
    const members = processIds.filter((other) => reach(id).has(other) && reach(other).has(id))
    members.forEach((member) => placed.add(member))
    const inside = new Set(members)
    const entered = new Set(usable.filter((one) => !inside.has(one.fromProcessId)).map((one) => one.toProcessId))
    loops.push({
      processIds: members,
      connectionIds: usable.filter((one) => inside.has(one.fromProcessId) && inside.has(one.toProcessId)).map((one) => one.connectionId),
      head: members.find((member) => entered.has(member)) ?? members[0],
    })
  }
  return loops
}

/** A published revision's loops and how many passes its runs make. */
export function revisionLoops(snapshot: unknown): { onLoop: Set<string>; passes: number } {
  const graph = (snapshot && typeof snapshot === 'object' ? snapshot : {}) as
    { processes?: unknown; connections?: unknown; loopPasses?: unknown }
  const processes = Array.isArray(graph.processes) ? graph.processes as { processId?: unknown }[] : []
  const connections = Array.isArray(graph.connections) ? graph.connections as Partial<LoopConnection>[] : []
  const loops = flowLoops(processes.flatMap((one) => typeof one?.processId === 'string' ? [one.processId] : []),
    connections.filter((one): one is LoopConnection => typeof one?.connectionId === 'string'
      && typeof one.fromProcessId === 'string' && typeof one.toProcessId === 'string'))
  return {
    onLoop: new Set(loops.flatMap((loop) => loop.processIds)),
    passes: typeof graph.loopPasses === 'number' ? graph.loopPasses : LOOP_PASSES,
  }
}

/** Which pass of its loop each step is, by step id: the first step of a node is its first pass. Steps off loops have none. */
export function stepPasses(steps: readonly { stepId: string; nodeId: string; sequenceNo: number }[], onLoop: ReadonlySet<string>): Map<string, number> {
  const count = new Map<string, number>()
  const passes = new Map<string, number>()
  for (const step of [...steps].sort((left, right) => left.sequenceNo - right.sequenceNo)) {
    if (!onLoop.has(step.nodeId)) continue
    const pass = (count.get(step.nodeId) ?? 0) + 1
    count.set(step.nodeId, pass)
    passes.set(step.stepId, pass)
  }
  return passes
}
