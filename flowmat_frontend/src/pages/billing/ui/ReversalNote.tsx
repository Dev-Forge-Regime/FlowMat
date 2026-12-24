import { t } from '../../../shared/i18n/t'
import type { Reversal } from '../model/reversals'

/**
 * What the file shows about money coming back (ADR-100), and for a line already recorded what there is to do. {@code side}
 * is which way the noted line goes.
 */
export function ReversalNote({ found, side, recordedAs }: {
  found: Reversal; side: 'deposit' | 'withdrawal'; recordedAs: string | null
}) {
  // Something left for a person to do reads as a warning, not as a hint.
  return <span className={recordedAs ? 'statement-note ui-warning' : 'statement-note inspector-hint'}>
    {noteText(found, side, recordedAs)}</span>
}

function noteText(found: Reversal, side: 'deposit' | 'withdrawal', number: string | null): string {
  const { date } = found
  switch (found.kind) {
    case 'unsure':
      return found.why === 'far'
        ? t('The same amount goes the other way on {date}, too far apart to be taken for a return. Check it.', { date })
        : t('The same amount goes the other way more than once or for more than one line. Check which came back.')
    case 'returned':
      return number ? t('This file shows it going back on {date}. Cancel {number} if it did.', { date, number })
        : t('This file shows it going back on {date}, so it is not ticked to record.', { date })
    case 'came':
      if (side === 'deposit') {
        return number ? t('This looks like money that went out on {date} coming back. Cancel {number} if it is.', { date, number })
          : t('This looks like money that went out on {date} coming back, so it is not ticked to record.', { date })
      }
      return number ? t('This looks like paying back money that came in on {date}. Cancel {number} if it is.', { date, number })
        : t('This looks like paying back money that came in on {date}, so it is not ticked to record.', { date })
    case 'sameDay':
      return number ? t('The same amount also goes the other way on {date}. Cancel {number} if the money was returned.', { date, number })
        : t('The same amount also goes the other way on {date}, so it is not ticked to record.', { date })
  }
}
