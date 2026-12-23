/** The text of a CSV file as Korean Windows may have saved it (docs/architecture/adr/ADR-091-xlsx-import.md). */

export class TextEncodingError extends Error {
  constructor() {
    super('The file is in no encoding that can be read.')
    this.name = 'TextEncodingError'
  }
}

function strictly(encoding: string, bytes: Uint8Array): string | null {
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** UTF-16 by its byte order mark, else UTF-8, else CP949 (the browser's "euc-kr"). Nothing is replaced or guessed at. */
export function decodeText(bytes: Uint8Array): string {
  const mark = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null
  const text = mark ? strictly(mark, bytes) : (strictly('utf-8', bytes) ?? strictly('euc-kr', bytes))
  if (text === null) throw new TextEncodingError()
  return text
}

/**
 * A chosen text file. It is read as UTF-8, as before; only when that left replacement characters, so the bytes may be
 * something else, are they decoded again.
 */
export async function readText(file: Pick<File, 'text' | 'arrayBuffer'>): Promise<string> {
  const text = await file.text()
  if (!text.includes('\uFFFD')) return text
  return decodeText(new Uint8Array(await file.arrayBuffer()))
}
