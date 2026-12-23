import type { AttributeRow } from '../model/setupAttributesModel'
import { t } from '../../../shared/i18n/t'
export function SetupAttributeFields({ label, rows, onChange, disabled = false }: {
  label: string; rows: AttributeRow[]; onChange: (rows: AttributeRow[]) => void; disabled?: boolean
}) {
  return <fieldset disabled={disabled} className="ui-frame">
    <legend>{label}</legend>
    {rows.map((row, index) => <div key={index} className="ui-action-row ui-mb6">
      <label className="ui-field--shrink">{t('{label} name {n}', { label, n: index + 1 })}<input value={row.name} maxLength={50}
        data-width="attribute" onChange={(event) => onChange(rows.map((one, i) => i === index ? { ...one, name: event.target.value } : one))} /></label>
      <label className="ui-field--shrink">{t('{label} value {n}', { label, n: index + 1 })}<input value={row.value} maxLength={100}
        data-width="attribute" onChange={(event) => onChange(rows.map((one, i) => i === index ? { ...one, value: event.target.value } : one))} /></label>
      <button type="button" aria-label={t('Remove {toLowerCase} {index}', { toLowerCase: label.toLowerCase(), index: index + 1 })} onClick={() => onChange(rows.filter((_, i) => i !== index))}>{t('Remove')}</button>
    </div>)}
    <button type="button" disabled={rows.length >= 20} onClick={() => onChange([...rows, { name: '', value: '' }])}>{t('Add {label}', { label: label.toLowerCase() })}</button>
  </fieldset>
}
