import { useEffect, useId, useRef, useState, type KeyboardEvent, type ToggleEvent } from 'react'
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
    panel.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    const fitsBelow = box.bottom + panel.offsetHeight + 4 <= window.innerHeight
    panel.style.top = `${fitsBelow ? box.bottom + 4 : box.top - panel.offsetHeight - 4}px`
    panel.style.left = `${Math.max(4, box.right - panel.offsetWidth)}px`
  }

  /** The arrow keys, Home and End move between the actions; Escape closes and the button takes the keyboard back. */
  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      list.current?.hidePopover()
      button.current?.focus()
      return
    }
    const items = [...(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
    const at = items.indexOf(document.activeElement as HTMLButtonElement)
    const to = event.key === 'ArrowDown' ? (at + 1) % items.length
      : event.key === 'ArrowUp' ? (at - 1 + items.length) % items.length
      : event.key === 'Home' ? 0
      : event.key === 'End' ? items.length - 1
      : -1
    if (to < 0) return
    event.preventDefault()
    items[to]?.focus()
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
      <div ref={list} id={id} popover="auto" className="row-menu__list" onToggle={place} onKeyDown={move}>
        {actions.map((action) => (
          <button
            key={action.label}
            type="button"
            aria-label={action.name}
            className={`row-menu__item${action.danger ? ' row-menu__item--danger' : ''}`}
            disabled={action.disabled}
            onClick={() => {
              list.current?.hidePopover()
              // Back to the button first, so an action that opens nothing does not drop the keyboard at the page's start.
              button.current?.focus()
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
