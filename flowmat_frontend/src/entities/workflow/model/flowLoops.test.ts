import { describe, expect, it } from 'vitest'
import { flowLoops, revisionLoops, stepPasses } from './flowLoops'

const link = (connectionId: string, fromProcessId: string, toProcessId: string) => ({ connectionId, fromProcessId, toProcessId })
const LINKS = [link('c1', 'in', 'ask'), link('c2', 'ask', 'gate'), link('c3', 'gate', 'out'), link('c4', 'gate', 'ask')]

describe('loops of a graph', () => {
  it('finds each loop with its connections and where it is entered', () => {
    // The gate is drawn first, but the loop is entered at Ask.
    expect(flowLoops(['gate', 'in', 'ask', 'out'], LINKS)).toEqual([
      { processIds: ['gate', 'ask'], connectionIds: ['c2', 'c4'], head: 'ask' },
    ])
    expect(flowLoops(['a', 'b'], [link('aa', 'a', 'a'), link('ab', 'a', 'b')]))
      .toEqual([{ processIds: ['a'], connectionIds: ['aa'], head: 'a' }])
  })

  it('has none in a line, and leaves out connections to a process that is gone', () => {
    expect(flowLoops(['in', 'ask', 'gate', 'out'], LINKS.slice(0, 3))).toEqual([])
    expect(flowLoops(['ask'], LINKS)).toEqual([])
  })

  it('reads a revision with its own limit, 10 without one, and nothing from no snapshot', () => {
    const snapshot = { processes: ['in', 'ask', 'gate', 'out'].map((processId) => ({ processId })), connections: LINKS }
    expect(revisionLoops({ ...snapshot, loopPasses: 3 })).toEqual({ onLoop: new Set(['ask', 'gate']), passes: 3 })
    expect(revisionLoops(snapshot).passes).toBe(10)
    expect(revisionLoops(undefined).onLoop.size).toBe(0)
  })

  it('numbers the steps of a node on a loop as its passes, whatever order they come in', () => {
    const step = (sequenceNo: number, nodeId: string) => ({ stepId: `s${sequenceNo}`, sequenceNo, nodeId })
    expect(stepPasses([step(4, 'ask'), step(1, 'in'), step(2, 'ask'), step(3, 'gate')], new Set(['ask', 'gate'])))
      .toEqual(new Map([['s2', 1], ['s3', 1], ['s4', 2]]))
  })
})
