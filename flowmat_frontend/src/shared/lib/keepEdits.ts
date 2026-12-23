/**
 * A form that is being filled while its record is saved again elsewhere: the fields the user changed since `before` keep
 * what the user wrote, and the others take what is saved now.
 */
export function keepEdits<Form extends object>(before: Form, current: Form, saved: Form): Form {
  const next = { ...current }
  for (const key of Object.keys(saved) as Array<keyof Form>) {
    if (current[key] === before[key]) next[key] = saved[key]
  }
  return next
}
