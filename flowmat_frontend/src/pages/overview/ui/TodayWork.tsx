import { Link } from 'react-router-dom'
import { useTodayWorkQuery, type TodayWorkDto } from '../../../entities/billing/api/useTodayWork'
import { t } from '../../../shared/i18n/t'
import { won } from '../../billing/model/billingModel'
import { groupsToDo, workLink, workScreen, type WorkKind } from '../model/todayWorkModel'

function title(kind: WorkKind, work: TodayWorkDto): string {
  switch (kind) {
    case 'toShip': return t('Ship by today')
    case 'toInvoice': return t('Shipped, not invoiced')
    case 'toCollect': return t('Past due from customers')
    case 'toPay': return t('Pay suppliers by {date}', { date: work.payUntil })
    case 'lateDeliveries': return t('Late from suppliers')
  }
}

function dateTitle(kind: WorkKind): string {
  return kind === 'toInvoice' ? t('Shipped on') : kind === 'toShip' ? t('Due date') : kind === 'lateDeliveries' ? t('Expected on') : t('Pay by')
}

/**
 * What someone has to act on today (docs/architecture/adr/ADR-111-today-work.md): documents the server picked by their dates, each
 * with a link to where it is done. `below` is how many items are under their safety stock, null when that could not be read.
 */
export function TodayWork({ projectId, below }: { projectId: string; below: number | null }) {
  const query = useTodayWorkQuery(projectId)
  const work = query.data
  const groups = groupsToDo(work)
  return <section aria-label={t("Today's work")} className="overview-work">
    <h2>{t("Today's work")}</h2>
    {query.isPending && <p>{t('Loading...')}</p>}
    {query.isError && <p role="alert">{t("Could not load today's work.")}</p>}
    {work && groups.length === 0 && !work.brokenPromises && below === 0 && <p className="inspector-hint">{t('Nothing is waiting today.')}</p>}
    {work && groups.map(({ kind, group }) => <details key={kind}>
      <summary><span>{title(kind, work)}</span> <strong>{group.count}</strong> <span className="overview-work__amount">{won(group.amount)}</span></summary>
      <div className="ui-scroll-x"><table aria-label={title(kind, work)}>
        <thead><tr><th>{t('Number')}</th><th>{t('Partner')}</th><th>{dateTitle(kind)}</th>
          <th className="overview-number">{t('Amount')}</th></tr></thead>
        <tbody>{group.rows.map((row) => <tr key={row.id}>
          <td><Link to={workLink(projectId, kind, row)}>{row.number}</Link></td><td>{row.partnerName ?? '—'}</td>
          <td className="ui-nowrap-text">{row.date}</td><td className="overview-number">{won(row.amount)}</td>
        </tr>)}</tbody>
      </table></div>
      {group.unpricedLines > 0 && <p className="inspector-hint">{t('{count} lines have no price and are not in the amount.', { count: group.unpricedLines })}</p>}
      {group.count > group.rows.length && <p className="inspector-hint">{t('The oldest {shown} of {count} are shown.', { shown: group.rows.length, count: group.count })}</p>}
      <p><Link to={workScreen(projectId, kind)}>{t('Open the screen')}</Link></p>
    </details>)}
    {work && work.brokenPromises > 0 && <p className="overview-work__stock"><Link to={`/projects/${encodeURIComponent(projectId)}/billing/collections`}>
      {t('{count} customers did not pay as promised', { count: work.brokenPromises })}</Link></p>}
    {below !== null && below > 0 && <p className="overview-work__stock"><Link to={`/projects/${encodeURIComponent(projectId)}/inventory?tab=stock`}>
      {t('{count} below safety stock', { count: below })}</Link></p>}
  </section>
}
