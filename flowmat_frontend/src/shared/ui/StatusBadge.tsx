import { nameOf } from '../i18n/t'
import { statusTone, type StatusKind } from './statusTone'
import './ui.css'

/** A stored status code as a word in the screen's language, with a mark (docs/design/ui-direction.md). */
export function StatusBadge({ kind, status }: { kind: StatusKind; status: string }) {
  return (
    <span className={`status status--${statusTone(status)}`}>
      {nameOf(`${kind}Status`, status.replace(/_/g, ' '))}
    </span>
  )
}
