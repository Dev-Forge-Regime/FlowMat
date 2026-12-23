import { t } from '../i18n/t'
import './ui.css'

export interface FilterChip {
  key: string
  /** The condition in words: "Status: active". */
  label: string
  remove: () => void
}

/**
 * The conditions a list is filtered by, each with its own way off (docs/design/ui-direction.md). Put it inside the
 * filter's own row: when the last chip goes, the keyboard goes to that row's first field.
 */
export function FilterChips({ chips }: { chips: FilterChip[] }) {
  if (chips.length === 0) return null
  return (
    <ul className="filter-chips" aria-label={t('Applied filters')}>
      {chips.map((chip) => (
        <li key={chip.key}>
          <button type="button" className="filter-chips__chip" aria-label={t('Stop filtering by {label}', { label: chip.label })}
            onClick={(event) => {
              // The chip goes away with its condition, so the keyboard moves on first.
              const item = event.currentTarget.parentElement!
              const next = (item.nextElementSibling ?? item.previousElementSibling)?.querySelector('button')
              const field = item.parentElement!.parentElement!.querySelector<HTMLElement>('input, select')
              ;(next ?? field)?.focus()
              chip.remove()
            }}>
            {chip.label}<span aria-hidden="true">×</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
