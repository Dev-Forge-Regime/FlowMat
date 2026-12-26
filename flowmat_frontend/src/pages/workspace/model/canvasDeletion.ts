import { getRelatedConnectionIds } from '../../../entities/workflow/model/connectionPolicy'
import { t } from '../../../shared/i18n/t'

type Edge = { id: string; fromProcessId: string; toProcessId: string }

/** What is being deleted on the canvas: processes and connections, by id. */
export interface DeleteSelection {
  nodeIds: string[]
  edgeIds: string[]
}

/** How a selection is deleted: one connection, one process with its connections, or everything at once. */
export type DeletePlan =
  | { kind: 'nothing' }
  | { kind: 'connection'; connectionId: string }
  | { kind: 'process'; processId: string }
  | { kind: 'elements' }

/**
 * The question to ask before deleting, when processes would take connections or their ports with them, which undo does not
 * bring back; none when nothing else goes.
 * The connections not in the selection are counted as implicit for more than one process.
 */
export function deleteConfirmation({ nodeIds, edgeIds }: DeleteSelection, edges: readonly Edge[],
  portsOf: (nodeId: string) => number = () => 0): string | null {
  if (nodeIds.length === 0) return null
  const connected = new Set<string>()
  for (const nodeId of nodeIds) {
    for (const edgeId of getRelatedConnectionIds([...edges], nodeId)) connected.add(edgeId)
  }
  const ports = nodeIds.reduce((sum, nodeId) => sum + portsOf(nodeId), 0)
  if (connected.size === 0) {
    if (ports === 0) return null
    if (nodeIds.length > 1) return t('Deleting {nodes} nodes also deletes their ports, and cannot be undone. Continue?', { nodes: nodeIds.length })
    return ports === 1 ? t('Deleting this node also deletes its port, and cannot be undone. Continue?')
      : t('Deleting this node also deletes its {count} ports, and cannot be undone. Continue?', { count: ports })
  }
  const implicit = [...connected].filter((edgeId) => !edgeIds.includes(edgeId)).length
  const values = { nodes: nodeIds.length, count: connected.size, implicit, ports }
  if (ports > 0) {
    if (nodeIds.length === 1) {
      return t('Deleting this node also deletes its connections ({count}) and ports ({ports}), and cannot be undone. Continue?', values)
    }
    return implicit > 0
      ? t('Deleting {nodes} nodes also deletes their connections ({count}, {implicit} not selected) and ports ({ports}), and cannot be undone. Continue?', values)
      : t('Deleting {nodes} nodes also deletes their connections ({count}) and ports ({ports}), and cannot be undone. Continue?', values)
  }
  if (nodeIds.length === 1) {
    return connected.size === 1 ? t('Deleting this node will also remove 1 connected connection. Continue?')
      : t('Deleting this node will also remove {count} connected connections. Continue?', { count: connected.size })
  }
  return implicit > 0
    ? t('Deleting {nodes} nodes will also remove {count} connected connections ({implicit} implicit). Continue?', { ...values })
    : t('Deleting {nodes} nodes will also remove {count} connected connections. Continue?', { ...values })
}

/**
 * One connection is deleted on its own, and so is one process whose selected connections are all its own (they go with
 * it); anything else is deleted together.
 */
export function deletePlan({ nodeIds, edgeIds }: DeleteSelection, edges: readonly Edge[]): DeletePlan {
  if (nodeIds.length === 0 && edgeIds.length === 0) return { kind: 'nothing' }
  if (nodeIds.length === 0 && edgeIds.length === 1) return { kind: 'connection', connectionId: edgeIds[0] }
  if (nodeIds.length === 1) {
    const own = new Set(getRelatedConnectionIds([...edges], nodeIds[0]))
    if (edgeIds.every((edgeId) => own.has(edgeId))) return { kind: 'process', processId: nodeIds[0] }
  }
  return { kind: 'elements' }
}
