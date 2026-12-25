/**
 * Process names that were typed but could not be saved, with the reason, by process. The inspector leaves the screen when
 * something else is selected, so they are kept here and shown again with the process they were typed for.
 */
export const unsavedNames = new Map<string, { name: string; reason: string }>()
