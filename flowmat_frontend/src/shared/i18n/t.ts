import { currentLanguage } from './language'
import { ko } from './ko'

/**
 * The text in the current language. The English text is the key: a missing translation shows the English, never a key.
 * Placeholders are written {name} and filled from values.
 */
export function t(text: string, values?: Record<string, string | number>): string {
  const template = currentLanguage() === 'ko' ? ko[text] ?? text : text
  if (!values) return template
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in values ? String(values[name]) : match))
}

/** A short Korean name for a check's code, shown before the server's English message; null in English. */
export function issueTitle(code: string): string | null {
  return currentLanguage() === 'ko' ? ko[`issue:${code}`] ?? null : null
}

/**
 * A name that comes from data rather than the code, in the current language: a seeded unit ("unit:Kilogram"), a unit type,
 * or a stored code such as an item's category or status. The "<group>:<name>" key is looked up in ko; a name someone typed
 * themselves, or one with no entry, shows as it is.
 */
export function nameOf(group: string, name: string): string {
  return currentLanguage() === 'ko' ? ko[`${group}:${name}`] ?? name : name
}

/** A LOT's status in a list to choose from: the word its badge shows in Korean, the stored code otherwise. */
export function lotStatusWord(status: string): string {
  return currentLanguage() === 'ko' ? nameOf('lotStatus', status.replace(/_/g, ' ')) : status
}

/** "error" and "warning" as words in the current language. */
export function severityWord(severity: string): string {
  return t(severity === 'error' ? 'error' : severity === 'warning' ? 'warning' : severity)
}
