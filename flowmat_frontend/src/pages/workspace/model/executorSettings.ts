import type { ExecutorSetting } from '../../../entities/workflow/api/nodeExecutors'
import { t } from '../../../shared/i18n/t'

/** What the form holds: the text of each field, whether or not the field is in use. */
export type SettingsDraft = Record<string, string>

export function toDraft(settings: ExecutorSetting[], config: Record<string, unknown>): SettingsDraft {
  return Object.fromEntries(settings.map((field) => {
    const value = config[field.name]
    if (value === undefined || value === null) return [field.name, '']
    return [field.name, field.type === 'JSON' ? JSON.stringify(value, null, 2) : String(value)]
  }))
}

export function inUse(field: ExecutorSetting, draft: SettingsDraft): boolean {
  return field.dependsOn === null || field.dependsOnValues.includes(draft[field.dependsOn] ?? '')
}

/** The config the draft stands for, or what is wrong with each field. The server checks it again. */
export function readDraft(settings: ExecutorSetting[], draft: SettingsDraft):
  { config: Record<string, unknown>; problems: Record<string, string> } {
  const config: Record<string, unknown> = {}
  const problems: Record<string, string> = {}
  for (const field of settings) {
    if (!inUse(field, draft)) continue
    const text = (draft[field.name] ?? '').trim()
    if (text === '') {
      if (field.required) problems[field.name] = t('Enter a value.')
      continue
    }
    if (field.type === 'CHOICE') config[field.name] = text
    else if (field.type === 'JSON') {
      try {
        config[field.name] = JSON.parse(text) as unknown
      } catch {
        problems[field.name] = t('This is not valid JSON.')
      }
    } else {
      const value = Number(text)
      if (!Number.isFinite(value)) problems[field.name] = t('Enter a number.')
      else if (field.type === 'INTEGER' && (!Number.isInteger(value)
        || (field.min !== null && value < field.min) || (field.max !== null && value > field.max))) {
        problems[field.name] = t('Enter a whole number from {min} to {max}.', {
          min: String(field.min ?? ''), max: String(field.max ?? '') })
      } else config[field.name] = value
    }
  }
  return { config, problems }
}

/** A stored value as the summary shows it. */
export function settingText(field: ExecutorSetting, value: unknown): string {
  if (value === undefined || value === null) return t('Not set')
  if (field.type === 'CHOICE') {
    const choice = field.choices.find((one) => one.value === value)
    return choice ? t(choice.label) : String(value)
  }
  return field.type === 'JSON' ? JSON.stringify(value) : String(value)
}
