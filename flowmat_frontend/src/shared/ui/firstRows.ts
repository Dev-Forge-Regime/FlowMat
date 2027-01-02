import { useState } from 'react'

const STEP = 200

/**
 * The first rows of a long list that is already loaded: drawing thousands makes the screen slow to open and every key typed beside it
 * slow too. Searching still looks through all of them, and {@link MoreDrawn} shows the next ones.
 */
export function useFirstRows<T>(rows: T[]) {
  const [limit, setLimit] = useState(STEP)
  return { rows: rows.length > limit ? rows.slice(0, limit) : rows, total: rows.length, more: () => setLimit((now) => now + STEP) }
}
