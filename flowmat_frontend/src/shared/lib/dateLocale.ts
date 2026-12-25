import { currentLanguage } from '../i18n/language'

/** The locale dates are written in: Korean on the Korean screens, otherwise the browser's own. */
export function dateLocale(): string | undefined {
  return currentLanguage() === 'ko' ? 'ko-KR' : undefined
}
