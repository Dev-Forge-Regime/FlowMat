type Ask = () => Promise<boolean>

const guards = new Set<Ask>()

/** A screen with something unsaved asks here before the whole app is left, as on logging out. Returns how to stop asking. */
export function guardLeaving(ask: Ask): () => void {
  guards.add(ask)
  return () => { guards.delete(ask) }
}

/** Whether the person may go: every screen that holds something back was asked and agreed. */
export async function mayLeave(): Promise<boolean> {
  for (const ask of [...guards]) {
    if (!await ask()) return false
  }
  return true
}
