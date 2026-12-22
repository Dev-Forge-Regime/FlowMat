/**
 * The room left around what is fitted into view, as React Flow's padding. `share` is how much larger than the fitted
 * boxes the view is: 0.15 shows them in a view 15% larger, half of that room on each side. React Flow takes a bare number
 * as pixels, so the share goes over as a percentage of the view.
 */
export function roomAround(share: number): `${number}%` {
  return `${(1 - 1 / (1 + share)) * 50}%`
}
