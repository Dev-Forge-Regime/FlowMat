import { useProjectEditionQuery } from '../../entities/project/api/useProjectEdition'
import { currentLanguage } from '../../shared/i18n/language'
import { t } from '../../shared/i18n/t'
import { erpMoveOn, isErpScreen } from './movedModel'

/**
 * Above an ERP screen of a project whose ERP moved to its own service: since when, that this is old, and where to go (ADR-124). Asks for nothing
 * on other screens.
 */
export function MovedNotice({ projectId, pathname }: { projectId: string; pathname: string }) {
  const edition = useProjectEditionQuery(isErpScreen(pathname) ? projectId : '').data
  const move = erpMoveOn(pathname, edition)
  if (!move) return null
  const day = new Intl.DateTimeFormat(currentLanguage(), { dateStyle: 'long' }).format(new Date(move.movedAt))
  return (
    <div className="shell-moved" role="status">
      <p>
        <strong>{t('This project’s ERP moved to the new ERP on {day}.', { day })}</strong>{' '}
        {t('The ERP records here are old. You can look at them but not change them.')}
      </p>
      {move.url && <a href={move.url}>{t('Open the new ERP')}</a>}
    </div>
  )
}
