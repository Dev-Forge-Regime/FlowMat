import { useState } from 'react'

/** A day typed to its end: while a year is being typed the field already gives days of the years 2, 20 and 204. */
const whole = (day: string) => Number(day.slice(0, 4)) >= 1000

/**
 * A date field whose value narrows what is read: kept in the address, or asked of the server. The address answers a moment
 * late, and a date field given back its old value after a key drops the rest of what is being typed; here the field keeps
 * what was typed until it is left. Only whole days are passed on, and an empty value when the field was cleared.
 */
export function DateInput({ value, onChange, max, label }: {
  value: string; onChange: (day: string) => void; max?: string; label?: string
}) {
  const [typed, setTyped] = useState<string | null>(null)
  return (
    <input type="date" value={typed ?? value} max={max} aria-label={label}
      onChange={(event) => {
        const day = event.target.value
        setTyped(day)
        if (day ? whole(day) : !event.target.validity.badInput) onChange(day)
      }}
      onBlur={() => setTyped(null)} />
  )
}
