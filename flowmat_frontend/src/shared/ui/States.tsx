import type { ReactNode } from 'react'
import { t } from '../i18n/t'
import './ui.css'

/** Why there is nothing here, and one thing to do about it. */
export function EmptyState({ message, children }: { message: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <p>{message}</p>
      {children}
    </div>
  )
}

/** Still being read: the same look in every list. */
export function LoadingState({ message }: { message: string }) {
  return <p className="loading-state">{message}</p>
}

/** What could not be loaded, where it would have been, with a way to ask again. */
export function ErrorState({ message, onRetry, action }: { message: string; onRetry: () => void; action?: string }) {
  return (
    <div role="alert" className="error-state">
      <p>{message}</p>
      <button type="button" onClick={onRetry}>{action ?? t('Try again')}</button>
    </div>
  )
}
