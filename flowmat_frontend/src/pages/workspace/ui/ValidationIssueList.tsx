import { Fragment } from 'react'
import type { WorkflowValidationIssue } from '../../../entities/workflow/api/useWorkflowValidationQuery'
import { evidenceRows, fixableCount, issueFixes, issueHides, sortedValidationIssues } from '../model/validationPanelModel'
import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { issueTitle, severityWord, t } from '../../../shared/i18n/t'

/**
 * The workflow check's issues, errors first (archify's diagnostic shape). Each issue's button selects what it is about;
 * under it are the edits that clear it, the derived warnings it explains (not listed separately) and, folded, the evidence
 * the rule looked at, with process IDs as names. The button's name stays "severity: CODE — message". A required input
 * with nothing connected can be marked as taken from stock in one click, where the editor can change it.
 */
export function ValidationIssueList({ issues, nameOf, placeOf, onSelect, onTakeFromStock }: {
  issues: WorkflowValidationIssue[]
  nameOf: (id: string) => string
  /** Where the issue is by canvas names; with a Korean title it stands in for the server's message, which names ids. */
  placeOf?: (issue: WorkflowValidationIssue) => string | null
  onSelect: (issue: WorkflowValidationIssue) => void
  /** Makes the input not required: its material comes from stock, not from a connection. */
  onTakeFromStock?: (ioId: string) => void
}) {
  const fixable = fixableCount(issues)
  return (
    <>
      {fixable > 0 && <p className="inspector-hint">{t('{count} with a suggested fix', { count: fixable })}</p>}
      <ul className="validation-issues">
        {sortedValidationIssues(issues).map((issue, index) => {
          const fixes = issueFixes(issue)
          const hides = issueHides(issue)
          const rows = evidenceRows(issue.evidence, nameOf)
          const title = issueTitle(issue.code)
          return (
            <li key={`${issue.code}-${issue.connectionId ?? issue.ioId ?? issue.processId ?? ''}-${index}`}>
              <button type="button" onClick={() => onSelect(issue)} title={title ? `${issue.code} — ${translateServerMessage(issue.message)}` : issue.code}>
                {severityWord(issue.severity)}: {title ?? issue.code} — {(title && placeOf?.(issue)) || translateServerMessage(issue.message)}
              </button>
              {onTakeFromStock && issue.code === 'REQUIRED_INPUT_UNCONNECTED' && issue.ioId && (
                <button type="button" className="validation-issues__action" onClick={() => onTakeFromStock(issue.ioId as string)}>
                  {t('Take it from stock (not required)')}
                </button>
              )}
              {fixes.length > 0 && (
                <ul className="validation-issues__fixes" aria-label={t('Suggested fixes')}>
                  {fixes.map((fix) => <li key={fix}>{t('Fix: {fix}', { fix: translateServerMessage(fix) })}</li>)}
                </ul>
              )}
              {hides.length > 0 && (
                <p className="validation-issues__hides">
                  {hides.length === 1 ? t('Also explains a warning not listed separately:')
                    : t('Also explains {count} warnings not listed separately:', { count: hides.length })}{' '}
                  {hides.map((code) => issueTitle(code) ?? code).join(', ')}
                </p>
              )}
              {rows.length > 0 && (
                <details className="validation-issues__evidence">
                  <summary>{t('Evidence')}</summary>
                  <dl>
                    {rows.map((row) => (
                      <Fragment key={row.key}>
                        <dt>{row.label}</dt>
                        <dd>{row.text}</dd>
                      </Fragment>
                    ))}
                  </dl>
                </details>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}
