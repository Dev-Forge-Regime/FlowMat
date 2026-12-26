import { describe, expect, it } from 'vitest'
import { deleteConfirmation, deletePlan } from './canvasDeletion'

const edge = (id: string, fromProcessId: string, toProcessId: string) => ({ id, fromProcessId, toProcessId })
// mix -> bake -> pack, and a loop on bake; idle has none.
const edges = [edge('c1', 'mix', 'bake'), edge('c2', 'bake', 'pack'), edge('c3', 'bake', 'bake')]

describe('deleteConfirmation', () => {
  it('asks nothing for connections alone or a process with no connections', () => {
    expect(deleteConfirmation({ nodeIds: [], edgeIds: ['c1'] }, edges)).toBeNull()
    expect(deleteConfirmation({ nodeIds: ['idle'], edgeIds: [] }, edges)).toBeNull()
  })

  it('asks when a process with no connections would take its ports with it', () => {
    const ports = (id: string) => (({ idle: 3, single: 1 } as Record<string, number>)[id] ?? 0)
    expect(deleteConfirmation({ nodeIds: ['idle'], edgeIds: [] }, edges, ports))
      .toBe('Deleting this node also deletes its 3 ports, and cannot be undone. Continue?')
    expect(deleteConfirmation({ nodeIds: ['single'], edgeIds: [] }, edges, ports))
      .toBe('Deleting this node also deletes its port, and cannot be undone. Continue?')
    expect(deleteConfirmation({ nodeIds: ['idle', 'single'], edgeIds: [] }, edges, ports))
      .toBe('Deleting 2 nodes also deletes their ports, and cannot be undone. Continue?')
    expect(deleteConfirmation({ nodeIds: ['empty'], edgeIds: [] }, edges, ports)).toBeNull()
  })

  it('counts the connections a process takes with it, a loop once', () => {
    expect(deleteConfirmation({ nodeIds: ['bake'], edgeIds: [] }, edges))
      .toBe('Deleting this node will also remove 3 connected connections. Continue?')
    expect(deleteConfirmation({ nodeIds: ['mix'], edgeIds: [] }, edges))
      .toBe('Deleting this node will also remove 1 connected connection. Continue?')
  })

  it('says the ports go too, which undo does not bring back, along with the connections', () => {
    const ports = (id: string) => (({ bake: 3, mix: 1 } as Record<string, number>)[id] ?? 0)
    expect(deleteConfirmation({ nodeIds: ['bake'], edgeIds: [] }, edges, ports))
      .toBe('Deleting this node also deletes its connections (3) and ports (3), and cannot be undone. Continue?')
    expect(deleteConfirmation({ nodeIds: ['mix', 'bake'], edgeIds: ['c1'] }, edges, ports))
      .toBe('Deleting 2 nodes also deletes their connections (3, 2 not selected) and ports (4), and cannot be undone. Continue?')
    expect(deleteConfirmation({ nodeIds: ['mix', 'pack'], edgeIds: ['c1', 'c2'] }, edges, ports))
      .toBe('Deleting 2 nodes also deletes their connections (2) and ports (1), and cannot be undone. Continue?')
  })

  it('names the implicit ones for several processes, and leaves the note out when all were selected', () => {
    expect(deleteConfirmation({ nodeIds: ['mix', 'pack'], edgeIds: ['c1'] }, edges))
      .toBe('Deleting 2 nodes will also remove 2 connected connections (1 implicit). Continue?')
    expect(deleteConfirmation({ nodeIds: ['mix', 'pack'], edgeIds: ['c1', 'c2'] }, edges))
      .toBe('Deleting 2 nodes will also remove 2 connected connections. Continue?')
  })
})

describe('deletePlan', () => {
  it('does nothing for an empty selection', () => {
    expect(deletePlan({ nodeIds: [], edgeIds: [] }, edges)).toEqual({ kind: 'nothing' })
  })

  it('deletes one connection on its own, several together', () => {
    expect(deletePlan({ nodeIds: [], edgeIds: ['c2'] }, edges)).toEqual({ kind: 'connection', connectionId: 'c2' })
    expect(deletePlan({ nodeIds: [], edgeIds: ['c1', 'c2'] }, edges)).toEqual({ kind: 'elements' })
  })

  it('deletes one process on its own when the selected connections are its own', () => {
    expect(deletePlan({ nodeIds: ['bake'], edgeIds: [] }, edges)).toEqual({ kind: 'process', processId: 'bake' })
    expect(deletePlan({ nodeIds: ['bake'], edgeIds: ['c1', 'c3'] }, edges)).toEqual({ kind: 'process', processId: 'bake' })
  })

  it('deletes together when a selected connection is not the process\'s, or there are several processes', () => {
    expect(deletePlan({ nodeIds: ['mix'], edgeIds: ['c2'] }, edges)).toEqual({ kind: 'elements' })
    expect(deletePlan({ nodeIds: ['mix', 'pack'], edgeIds: [] }, edges)).toEqual({ kind: 'elements' })
  })
})
