import { t } from '../../../shared/i18n/t'

/** Above a form that came back with what was typed before something else was selected. */
export function UnsavedNotice({ onDiscard }: { onDiscard(): void }) {
  return (
    <div className="ws-unsaved">
      <p role="status">{t('There are changes here you have not saved.')}</p>
      <button type="button" onClick={onDiscard}>{t('Discard')}</button>
    </div>
  )
}
