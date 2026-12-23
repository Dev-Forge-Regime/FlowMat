import { Link, useRouteError } from 'react-router-dom'
import { t } from '../../shared/i18n/t'
import { errorDetail, isMissingChunk } from './routeErrorModel'
import '../../shared/ui/ui.css'

/**
 * What a screen that failed shows in its own place, so the menu around it stays (docs/design/ui-direction.md).
 * A reload is the way to ask again: the router and the lazy screen both keep a failure until then.
 */
export function RouteError() {
  const error = useRouteError()
  const missing = isMissingChunk(error)
  return (
    <div className="app-page">
      <h1>{t('This screen could not be shown')}</h1>
      <div role="alert" className="error-state">
        <p>{missing
          ? t('A part of the app could not be loaded. A new version may have been released; reload to get it.')
          : t('Something went wrong on this screen. What you saved before is kept.')}</p>
        <button type="button" onClick={() => window.location.reload()}>{missing ? t('Reload') : t('Try again')}</button>
        <Link to="/">{t('Go to home')}</Link>
      </div>
      <details>
        <summary>{t('Details')}</summary>
        <p className="ui-caption">{errorDetail(error)}</p>
      </details>
    </div>
  )
}
