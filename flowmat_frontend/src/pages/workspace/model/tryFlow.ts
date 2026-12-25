import { create } from 'zustand'
import type { KernelTime, KernelWalk, KernelWalkStep } from '../../../shared/lib/flowKernel'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { t } from '../../../shared/i18n/t'
import type { WorkOrderWorkingTimeDto } from '../../../entities/production/api/workOrderWorkingTime'

/** How a tried flow ended, in a line. */
export interface TryFlowSummary {
  tone: 'finished' | 'stopped' | 'failed' | 'unreadable'
  headline: string
}

/** One step of a tried flow as the panel lists it. */
export interface TryFlowRow {
  index: number
  nodeId: string
  name: string
  received: string
  status: KernelWalkStep['status']
  note: string | null
}

/** What reached a connection's far end, by connection: "6 kg". */
export type ConnectionFlows = Record<string, string>

/** A quantity with its unit as people read it, or "nothing measured". */
export function amount(snapshot: Record<string, unknown> | undefined): string {
  const quantity = snapshot?.quantity
  if (typeof quantity !== 'number') return t('nothing measured')
  const unit = typeof snapshot?.unit === 'string' ? ` ${snapshot.unit}` : ''
  return `${Number(quantity.toFixed(4))}${unit}`
}

export function summarizeWalk(walk: KernelWalk, nameOf: (id: string) => string): TryFlowSummary {
  if ('error' in walk) return { tone: 'unreadable', headline: t('Cannot run: {reason}', { reason: translateServerMessage(walk.error.message) }) }
  if (walk.status === 'failed') {
    const failed = walk.steps.find((step) => step.status === 'failed' && step.error)
    const reason = translateServerMessage(walk.failure?.message ?? '')
    return { tone: 'failed', headline: failed ? t('Fails at {name}: {reason}', { name: nameOf(failed.nodeId), reason }) : t('Fails: {reason}', { reason }) }
  }
  if (walk.status === 'running') {
    const refused = walk.steps.find((step) => step.status === 'refused')
    if (refused) {
      const reason = translateServerMessage(refused.refusal?.message ?? '')
      return { tone: 'stopped', headline: t('Stops at {name}: {reason}', { name: nameOf(refused.nodeId), reason }) }
    }
    const waiting = walk.steps.find((step) => step.status === 'planned')
    return { tone: 'stopped', headline: waiting ? t('{name} still waits for a branch', { name: nameOf(waiting.nodeId) }) : t('Stops before the end') }
  }
  const lost = lostByUnit(walk)
  // A loop that kept going back until its pass limit (docs/architecture/adr/ADR-045-closed-loops.md decision 3).
  const limited = walk.events.find((event) => event.type === 'connection_filtered' && event.payload.reason === 'loop_limit')
  return {
    tone: 'finished',
    headline: (walk.steps.length === 1 ? t('Reaches the end in 1 step') : t('Reaches the end in {count} steps', { count: walk.steps.length }))
      + (lost.length > 0 ? t(', losing {amounts} on the way', { amounts: lost.join(t(' and ')) }) : '')
      + (limited ? t('; the loop back to {name} stopped at its pass limit', { name: nameOf(String(limited.payload.targetNodeId)) }) : ''),
  }
}

/** The losses on the way, added up per unit. */
function lostByUnit(walk: Extract<KernelWalk, { steps: unknown }>): string[] {
  const totals = new Map<string, number>()
  for (const event of walk.events) {
    if (event.type !== 'transfer_loss') continue
    const unit = typeof event.payload.unit === 'string' ? event.payload.unit : ''
    totals.set(unit, (totals.get(unit) ?? 0) + Number(event.payload.lost ?? 0))
  }
  return [...totals].map(([unit, lost]) => `${Number(lost.toFixed(4))}${unit ? ` ${unit}` : ''}`)
}

/** Why a step stopped, in the screens' language; null when it did not. */
function reasonOf(step: KernelWalkStep): string | null {
  const message = step.refusal?.message ?? step.error?.message
  return message === undefined ? null : translateServerMessage(message)
}

export function walkRows(walk: KernelWalk, nameOf: (id: string) => string): TryFlowRow[] {
  if ('error' in walk) return []
  return walk.steps.map((step, index) => ({
    index,
    nodeId: step.nodeId,
    name: nameOf(step.nodeId),
    received: amount(step.input),
    status: step.status,
    note: reasonOf(step),
  }))
}

/** What reached each connection's far end: a step's input, or a Join's arrival. */
export function connectionFlows(walk: KernelWalk): ConnectionFlows {
  if ('error' in walk) return {}
  const flows: ConnectionFlows = {}
  // A connection on a loop carries once a pass (ADR-045): it says how many times, and the last amount.
  const times: Record<string, number> = {}
  const put = (connectionId: string, label: string) => {
    times[connectionId] = (times[connectionId] ?? 0) + 1
    flows[connectionId] = times[connectionId] > 1 ? t('{count} times, last {amount}', { count: times[connectionId], amount: label }) : label
  }
  for (const step of walk.steps) {
    const arrivals = step.input.arrivals
    if (Array.isArray(arrivals)) {
      for (const arrival of arrivals as Record<string, unknown>[]) {
        if (typeof arrival.connectionId === 'string') put(arrival.connectionId, amount(arrival))
      }
    } else if (step.connectionId) {
      put(step.connectionId, amount(step.input))
    }
  }
  return flows
}

/** The input a try starts with: a quantity, a unit and attributes typed as JSON; null with the reason when not valid. */
export function tryInput(quantity: string, unit: string, attributes: string):
  { input: Record<string, unknown> } | { problem: string } {
  const input: Record<string, unknown> = {}
  if (quantity.trim()) {
    const number = Number(quantity)
    if (!Number.isFinite(number)) return { problem: t('The quantity is not a number.') }
    input.quantity = number
  }
  if (unit.trim()) input.unit = unit.trim()
  if (attributes.trim()) {
    let parsed: unknown
    try {
      parsed = JSON.parse(attributes)
    } catch {
      return { problem: t('The attributes are not JSON.') }
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { problem: t('The attributes are a JSON object, like {"lot": "A"}.') }
    }
    input.attrs = parsed
  }
  return { input }
}

/**
 * A `datetime-local` value (`2026-12-21T09:00`) as an ISO time with the browser's offset, `2026-12-21T09:00:00+09:00`, as
 * the working-time API and the kernel take it. `offsetMinutes` is east of UTC (the negative of `getTimezoneOffset`). Null
 * when it is not a date and time.
 */
export function startTime(local: string, offsetMinutes: number): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/.exec(local.trim())
  if (!match) return null
  const sign = offsetMinutes < 0 ? '-' : '+'
  const total = Math.abs(offsetMinutes)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${match[1]}T${match[2]}:${match[3] ?? '00'}${sign}${pad(Math.floor(total / 60))}:${pad(total % 60)}`
}

/** The kernel's time for a work order: its working stretches from the API, starting at `start`. */
export function kernelTime(start: string, working: WorkOrderWorkingTimeDto): KernelTime {
  return { start, stretches: working.allTime ? [] : working.stretches, equipmentId: working.equipmentId, crew: working.crew }
}

/** A time the kernel wrote, as the panel shows it: `2026-12-21 13:00`, seconds when there are some, in the start's offset. */
export function shownTime(time: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?/.exec(time)
  if (!match) return time
  return `${match[1]} ${match[2]}${match[3] && match[3] !== '00' ? `:${match[3]}` : ''}`
}

/** How long from one time to another, as people say it: `4 h 30 min`, `2 min`, `45 s`. */
export function duration(from: string, to: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
  if (seconds < 60) return t('{seconds} s', { seconds })
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return t('{minutes} min', { minutes })
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours < 48) return rest === 0 ? t('{hours} h', { hours }) : t('{hours} h {minutes} min', { hours, minutes: rest })
  const days = Math.floor(hours / 24)
  const restHours = hours % 24
  return restHours === 0 ? t('{days} d', { days }) : t('{days} d {hours} h', { days, hours: restHours })
}

/**
 * When each tried step could start, by place in the walk, as the production step screen says it: `from 2026-12-21 13:00
 * (waits for PRESS, kim)` when it waited for working time, `from …` when only a delay held it, nothing when it could start
 * at once. The equipment goes by its code.
 */
export function timeNotes(walk: KernelWalk, equipmentCode: string | null): (string | null)[] {
  if ('error' in walk || !walk.times) return []
  return walk.times.map((time) => {
    if (!time.scheduledAt) return null
    const at = shownTime(time.scheduledAt)
    if (!time.held) return t('from {time}', { time: at })
    const names = [time.held.equipmentId ? equipmentCode ?? time.held.equipmentId : null, ...time.held.crew]
      .filter((name): name is string => Boolean(name))
    return names.length > 0 ? t('from {time} (waits for {names})', { time: at, names: names.join(', ') }) : t('from {time}', { time: at })
  })
}

/** When the tried flow ends and how long it takes from `start`: the latest end of a step. Null without times. */
export function timeSummary(walk: KernelWalk, start: string): string | null {
  if ('error' in walk || !walk.times) return null
  let last: string | null = null
  for (const time of walk.times) {
    if (time.endedAt && (last === null || Date.parse(time.endedAt) > Date.parse(last))) last = time.endedAt
  }
  return last === null ? null : t('Ends {time}, {duration} after the start', { time: shownTime(last), duration: duration(start, last) })
}

/** What the canvas shows of the last try: the amount on each connection, until the drawing changes. */
export const useTryFlowStore = create<{ flows: ConnectionFlows; setFlows(flows: ConnectionFlows): void }>((set) => ({
  flows: {},
  setFlows: (flows) => set({ flows }),
}))
