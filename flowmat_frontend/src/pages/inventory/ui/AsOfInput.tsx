import { t } from '../../../shared/i18n/t'
/**
 * The calendar day a view of approved BOMs uses (docs/domain/multi-level-bom.md M7): blank is the project's today, the
 * same as the server's default.
 */
export function AsOfInput({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="ui-inline-flex ui-setting">
      {t('As of')}
      <input type="date" aria-label={label} value={value} onChange={(event) => onChange(event.target.value)} />
      <span className="inspector-hint">{value ? t('revisions effective that day') : t('blank: the project\'s today')}</span>
    </label>
  )
}
