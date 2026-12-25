/*
 * A list and its form stand side by side, and on a narrow screen one above the other. Stacked, choosing a row changes a
 * form that is out of sight, so the screen follows it there and can come back.
 */

/** Whether the form stands under what comes before it rather than beside it. */
export function isBelowList(form: HTMLElement): boolean {
  const list = form.previousElementSibling
  return list !== null && form.getBoundingClientRect().top >= list.getBoundingClientRect().bottom - 1
}

/** Goes to a form that stands below its list and puts the focus on its heading; beside the list, nothing moves. */
export function showForm(form: HTMLElement | null): void {
  // After the frame: the heading then names what was chosen.
  requestAnimationFrame(() => {
    if (!form || !isBelowList(form)) return
    const heading = form.querySelector<HTMLElement>('h2, h3') ?? form
    heading.tabIndex = -1
    heading.scrollIntoView({ block: 'start' })
    heading.focus({ preventScroll: true })
  })
}

/** Goes back to the list's row marked data-row={id}, with the focus on its button. */
export function showRow(list: HTMLElement | null, id: string): void {
  requestAnimationFrame(() => {
    const row = list?.querySelector(`[data-row="${CSS.escape(id)}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'center' })
    row.querySelector('button')?.focus({ preventScroll: true })
  })
}
