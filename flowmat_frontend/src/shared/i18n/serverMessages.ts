/**
 * The server answers in English. In Korean the screens show its messages in Korean: each message the backend can send is
 * a template in serverMessages.ko.json, with every value it joins in as {0}, {1}, ... (scripts/i18n/extract-server-messages.mjs
 * lists them). A message matching no template stays as it came.
 */
import { currentLanguage } from './language'

type Compiled = { pattern: RegExp; slots: number[]; korean: string; english: string }

let exact: Map<string, string> | null = null
let patterns: Compiled[] = []

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Builds the lookup from a template table: whole messages by text, the rest as patterns, most literal text first. */
export function loadServerMessages(table: Record<string, string>) {
  exact = new Map()
  const compiled: Array<Compiled & { literal: number }> = []
  for (const [english, korean] of Object.entries(table)) {
    if (!/\{\d+\}/.test(english)) {
      exact.set(english, korean)
      continue
    }
    // A template that is mostly values ("{0} is {1}.") would match unrelated text too; those messages stay English.
    if ((english.replace(/\{\d+\}/g, ' ').match(/[A-Za-z]{2,}/g) ?? []).length < 2) continue
    const slots: number[] = []
    const source = english.split(/(\{\d+\})/).map((part) => {
      const slot = /^\{(\d+)\}$/.exec(part)
      if (!slot) return escape(part)
      slots.push(Number(slot[1]))
      return '([\\s\\S]*?)'
    }).join('')
    compiled.push({ pattern: new RegExp(`^${source}$`), slots, korean, english, literal: english.replace(/\{\d+\}/g, '').length })
  }
  patterns = compiled.sort((left, right) => right.literal - left.literal)
}

/**
 * Templates whose values are sentences of their own (the integration runs quote the run before), by the slots that are.
 * Only these are translated inside: any other value may be a name someone typed.
 */
const SENTENCE_SLOTS: Record<string, number[]> = {
  'Switched off after {0} failed runs in a row. The last: {1}': [1],
  '{0}, but reading the target back failed: {1}': [0, 1],
  'The response has no list of records at {0}.': [0],
}

/** A message the server put together from two sentences, both of which are known; null otherwise. */
function joined(message: string): string | null {
  for (let at = message.indexOf('. '); at >= 0; at = message.indexOf('. ', at + 2)) {
    const first = translateServerMessage(message.slice(0, at + 1))
    const rest = translateServerMessage(message.slice(at + 2))
    if (first !== message.slice(0, at + 1) && rest !== message.slice(at + 2)) return `${first} ${rest}`
  }
  return null
}

/** The message in the screens' language: Korean when chosen and known, otherwise as the server sent it. */
export function translateServerMessage(message: string): string {
  if (currentLanguage() !== 'ko' || exact === null) return message
  const whole = exact.get(message)
  if (whole !== undefined) return whole
  // Before the templates: one whose first value can be anything would take the sentence before it into that value.
  const both = joined(message)
  if (both !== null) return both
  for (const one of patterns) {
    const match = one.pattern.exec(message)
    if (!match) continue
    const values: Record<number, string> = {}
    const sentences = SENTENCE_SLOTS[one.english] ?? []
    one.slots.forEach((slot, index) => {
      values[slot] = sentences.includes(slot) ? translateServerMessage(match[index + 1]) : match[index + 1]
    })
    return one.korean.replace(/\{(\d+)\}/g, (_, slot: string) => values[Number(slot)] ?? '')
  }
  return message
}

/** Loads the Korean table in the background when the screens speak Korean; until it arrives, messages stay English. */
export function prepareServerMessages(): Promise<void> {
  if (currentLanguage() !== 'ko' || exact !== null) return Promise.resolve()
  return import('./serverMessages.ko.json').then((table) => loadServerMessages(table.default as Record<string, string>))
}
