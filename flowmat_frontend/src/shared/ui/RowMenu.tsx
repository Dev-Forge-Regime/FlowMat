import { useEffect, useId, useRef, useState, type ToggleEvent } from 'react'
import { t } from '../i18n/t'
import './ui.css'

export interface RowAction {
  label: string
  /** The accessible name, when it says more than the label does: which record it acts on. */
  name?: string
  onSelect: () => void
  danger?: boolean
  disabled?: boolean
}

/**
 * A row's less used actions behind one button (docs/design/ui-direction.md). The list is a popover: it closes on Escape
 * or a press elsewhere, and the keyboard goes from the button into it.
 */
export function RowMenu({ name, actions }: { name: string; actions: RowAction[] }) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)

  function place(event: ToggleEvent<HTMLDivElement>) {
    const next = event.newState === 'open'
    setOpen(next)
    const box = button.current?.getBoundingClientRect()
    const panel = list.current
    if (!next || !box || !panel) return
    const fitsBelow = box.bottom + panel.offsetHeight + 4 <= window.innerHeight
    panel.style.top = `${fitsBelow ? box.bottom + 4 : box.top - panel.offsetHeight - 4}px`
    panel.style.left = `${Math.max(4, box.right - panel.offsetWidth)}px`
  }

  // The list does not travel with the row, so scrolling puts it away.
  useEffect(() => {
    if (!open) return
    const close = () => list.current?.hidePopover()
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
    }
  }, [open])

  return (
    <span className="row-menu">
      <button ref={button} type="button" popoverTarget={id} aria-expanded={open} aria-label={t('More actions for {name}', { name })}
        data-act="end">
        {t('More')}
      </button>
      <div ref={list} id={id} popover="auto" className="row-menu__list" onToggle={place}>
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            aria-label={action.name}
            className={`row-menu__item${action.danger ? ' row-menu__item--danger' : ''}`}
            disabled={action.disabled}
            onClick={() => {
              list.current?.hidePopover()
              action.onSelect()
            }}
          >
            {action.label}
          </button>
        ))}
      </div>
    </span>
  )
}
