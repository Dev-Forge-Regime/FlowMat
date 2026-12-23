import type { ReactNode } from 'react'
import { nameOf } from '../i18n/t'
import { statusTone, type StatusKind, type StatusTone } from './statusTone'
import './ui.css'

/** A state the screen words itself (paid in full, switched off) with the mark that goes with it. */
export function StatusMark({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return <span className={`status status--${tone}`}>{children}</span>
}

/** A stored status code as a word in the screen's language, with a mark (docs/design/ui-direction.md). */
export function StatusBadge({ kind, status }: { kind: StatusKind; status: string }) {
  return <StatusMark tone={statusTone(status)}>{nameOf(`${kind}Status`, status.replace(/_/g, ' '))}</StatusMark>
}
