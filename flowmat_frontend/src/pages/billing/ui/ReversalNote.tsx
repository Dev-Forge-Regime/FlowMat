import { t } from '../../../shared/i18n/t'
import type { Reversal } from '../model/reversals'

/** What the file shows about money coming back (ADR-100), and for a line already recorded what there is to do. */
export function ReversalNote({ found, recordedAs }: { found: Reversal; recordedAs: string | null }) {
  if (found.kind === 'unsure') {
    return <span className="inspector-hint">{found.why === 'far'
      ? t('The same amount goes the other way on {date}, too long after to be taken for a return. Check it.', { date: found.date })
      : t('The same amount goes the other way more than once or for more than one line. Check which came back.')}</span>
  }
  return <span className="inspector-hint">{recordedAs
    ? t('This file shows it going back on {date}. Cancel {number} if it did.', { date: found.date, number: recordedAs })
    : t('This file shows it going back on {date}, so it is not ticked to record.', { date: found.date })}</span>
}
