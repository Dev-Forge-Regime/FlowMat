/** A lazily loaded screen whose file is gone: a new build was deployed, or the network dropped while asking for it. */
export function isMissingChunk(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error)
  return /ChunkLoadError|dynamically imported module|Importing a module script failed|Unable to preload CSS/i.test(text)
}

/**
 * What the folded details show: the error's name and message, without the stack. Tokens, addresses' query strings and
 * e-mail addresses are masked, since people paste or photograph this to ask for help.
 */
export function errorDetail(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}`
    : error && typeof error === 'object' && 'status' in error ? `${String(error.status)} ${'statusText' in error ? String(error.statusText) : ''}`.trim()
    : String(error)
  return text
    .replace(/eyJ[\w-]*\.[\w-]*\.[\w-]*/g, '[token]')
    .replace(/(Bearer|token|password|secret|code)([=:\s]+)[^\s&'"]+/gi, '$1$2[hidden]')
    .replace(/(https?:\/\/[^\s?#'"]+)[?#][^\s'"]*/g, '$1')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[e-mail]')
    .slice(0, 500)
}
