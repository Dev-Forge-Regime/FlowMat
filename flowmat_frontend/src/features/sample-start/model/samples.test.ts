import { describe, expect, it } from 'vitest'
import { localizeSample, SAMPLES } from './samples'

const shape = (spec: ReturnType<typeof localizeSample>) => {
  const codes = spec.items.map((item) => item.code)
  const node = (name: string) => spec.nodes.findIndex((one) => one.name === name)
  return {
    items: spec.items.map(({ code, type, unitId }) => [code, type, unitId]),
    stock: spec.stock,
    equipment: spec.equipment,
    nodes: spec.nodes.map((one) => ({ ports: one.ports, requirements: one.requirements })),
    connections: spec.connections.map((link) => [node(link.from), node(link.to), link.item, link.lossRate ?? 0]),
    portsKnown: spec.nodes.every((one) => one.ports.every(([, code]) => codes.includes(code))),
  }
}

describe('localizeSample', () => {
  it.each(SAMPLES.map((spec) => [spec.key, spec] as const))('%s has the same structure in both languages', (_key, spec) => {
    const ko = localizeSample(spec, 'ko')
    expect(shape(ko)).toEqual(shape(localizeSample(spec, 'en')))
    expect(shape(ko).portsKnown).toBe(true)
    expect(ko.connections.every((link) => ko.nodes.some((n) => n.name === link.from) && ko.nodes.some((n) => n.name === link.to))).toBe(true)
    expect(ko.items.every((item) => /[가-힣]/.test(item.name))).toBe(true)
    expect(ko.nodes.every((one) => /[가-힣]/.test(one.name))).toBe(true)
  })

  it('keeps English unchanged and the melon milk numbers of the trial', () => {
    const melon = SAMPLES[0]
    expect(localizeSample(melon, 'en')).toBe(melon)
    const ko = localizeSample(melon, 'ko')
    expect(ko.stock).toContainEqual(['MM-MILK', 150])
    expect(ko.connections.map((link) => link.lossRate)).toEqual([undefined, 0.02, 0.01])
    expect(ko.nodes.find((one) => one.name === '혼합')?.ports).toContainEqual(['output', 'MM-MIX', 112, 'kg'])
  })
})
