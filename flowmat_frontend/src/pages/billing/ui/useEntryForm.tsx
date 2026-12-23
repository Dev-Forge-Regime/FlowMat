import { useEffect, useRef, useState } from 'react'
import { t } from '../../../shared/i18n/t'

/**
 * The entry form of a money screen. A wide window shows it beside the list. A narrower one would have it far below a
 * long list, so it stays closed until the button at the screen's head opens it above the list, with the keyboard in
 * its first field. The form stays mounted either way: what was typed is kept when it closes.
 */
export function useEntryForm(label: string) {
  const [open, setOpen] = useState(false)
  const entry = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (open) entry.current?.querySelector<HTMLElement>('select, input')?.focus()
  }, [open])

  const button = (
    <button type="button" className="billing-open" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? t('Close the form') : label}
    </button>
  )
  return { button, entry, open }
}
