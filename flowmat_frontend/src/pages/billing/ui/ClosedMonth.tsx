import { useParams } from 'react-router-dom'
import { usePeriodCloseQuery } from '../../../entities/billing/api/usePeriodClose'
import { t } from '../../../shared/i18n/t'
import { inClosedMonth } from '../model/periodCloseModel'

/** The month this project is closed through, or null; screens under /projects/:projectId ask. */
export function useClosedThrough(): string | null {
  const { projectId = '' } = useParams<{ projectId: string }>()
  return usePeriodCloseQuery(projectId).data?.closedThrough ?? null
}

/** Said under a date field before anything is sent: a document of that day would be refused. */
export function ClosedDateNote({ closedThrough, date }: { closedThrough: string | null; date: string }) {
  if (!inClosedMonth(closedThrough, date)) return null
  return <p role="status" className="ui-warning ui-flush">
    {t('Closed through {month}; only the project owner can reopen it.', { month: closedThrough! })}</p>
}

/** Said beside a cancel button that cannot be used; short, so that a row of a narrow table does not grow tall with it. */
export function ClosedCancelNote({ closedThrough }: { closedThrough: string }) {
  return <span className="inspector-hint ui-nowrap-text">{t('Closed through {month}.', { month: closedThrough })}</span>
}
