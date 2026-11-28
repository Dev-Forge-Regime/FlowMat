import { afterEach, describe, expect, it } from 'vitest'
import type { WorkflowValidationIssue } from '../../../entities/workflow/api/useWorkflowValidationQuery'
import { setLanguageForTest } from '../../../shared/i18n/language'
import { issuePlace, planLimitText } from './koreanPlaces'

afterEach(() => setLanguageForTest('en'))

const names: Record<string, string> = { mix: '혼합', fill: '충전' }
const nameOf = (id: string) => names[id] ?? id
const canvas = {
  edges: [{ id: 'c1', source: 'mix', target: 'fill' }],
  portMap: { 'p-milk': { processIoId: 'p-milk', processId: 'mix', name: '원유' } },
} as never
const issue = (fields: Partial<WorkflowValidationIssue>): WorkflowValidationIssue =>
  ({ severity: 'error', code: 'X', processId: null, ioId: null, connectionId: null, message: 'm', ...fields })

describe('issuePlace', () => {
  it('names a port by its step and port, a connection by its ends and a step by its name', () => {
    expect(issuePlace(issue({ processId: 'mix', ioId: 'p-milk' }), canvas, nameOf)).toBe('혼합 / 원유')
    expect(issuePlace(issue({ connectionId: 'c1' }), canvas, nameOf)).toBe('혼합 → 충전')
    expect(issuePlace(issue({ processId: 'fill' }), canvas, nameOf)).toBe('충전')
  })

  it('has nothing to say for an issue about no place it knows', () => {
    expect(issuePlace(issue({}), canvas, nameOf)).toBeNull()
  })
})

describe('planLimitText', () => {
  const plan = {
    requirements: [{ at: 'mix:milk', processId: 'mix', itemName: '원유', shortage: 28.57151234, unit: 'kg' }],
    nodes: [{ processId: 'mix', minutes: 107.1428571 }],
  } as never

  it('words a shortage and the longest equipment step from the plan, in Korean', () => {
    setLanguageForTest('ko')
    expect(planLimitText({ kind: 'stock', at: 'mix:milk', processId: 'mix', message: '' }, plan, nameOf)).toBe('원유: 28.5715 kg 부족합니다.')
    expect(planLimitText({ kind: 'equipment-time', at: 'mix', processId: 'mix', message: '' }, plan, nameOf))
      .toBe('가장 긴 설비 단계는 혼합입니다: 107.1429분.')
  })

  it('leaves the other kinds to the server message', () => {
    expect(planLimitText({ kind: 'resource-capacity', at: 'energy', processId: null, message: 'x' }, plan, nameOf)).toBeNull()
  })
})
