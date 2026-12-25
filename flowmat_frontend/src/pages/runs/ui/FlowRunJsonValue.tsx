import { t } from '../../../shared/i18n/t'
import { flowRunJsonDisplay } from '../model/flowRunJson'

export function FlowRunJsonValue({ label, json, value, showAbsent = false }: {
  label: string
  json: string | null | undefined
  value: unknown
  showAbsent?: boolean
}) {
  const display = flowRunJsonDisplay(json, value)
  if (!display.present && !showAbsent) return null
  return <div>
    <strong>{label}</strong>
    <pre className="ui-preserve ui-long-text">
      {display.present ? display.text : t('No JSON value.')}
    </pre>
    {display.present && display.legacy && <p className="inspector-hint">
      {t('Legacy JSON response: numeric precision may already be lost.')}
    </p>}
  </div>
}
