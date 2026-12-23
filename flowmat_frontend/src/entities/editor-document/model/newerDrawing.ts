import { EDITOR_DOCUMENT_CONSTRUCTION_SCHEMA_VERSION } from '@dev-forge-regime/flowmat-editor'
import { t } from '../../../shared/i18n/t'

/**
 * A drawing of a later document version than this screen reads: a screen loaded before the app was updated meets one. It
 * cannot be shown, and must not be edited, until the page is loaded again.
 */
export class NewerDrawingError extends Error {
  constructor() {
    super(t('This drawing was saved by a newer screen. Reload the page.'))
    this.name = 'NewerDrawingError'
  }
}

export const isNewerDrawing = (error: unknown): boolean => error instanceof NewerDrawingError

export function refuseNewerDrawing(schemaVersion: number) {
  if (schemaVersion > EDITOR_DOCUMENT_CONSTRUCTION_SCHEMA_VERSION) throw new NewerDrawingError()
}
