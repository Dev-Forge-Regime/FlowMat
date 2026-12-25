/**
 * The address's parameters as they are now. The ones a screen was drawn with can be a change behind, and building the
 * next address from them would take that change back.
 */
export function addressParams(): URLSearchParams {
  return new URLSearchParams(window.location.search)
}
