import { XLSX_LIMITS, XlsxError } from './errors'

interface Entry {
  method: number
  flags: number
  compressed: number
  offset: number
}

/** Reads entries of a ZIP file by name, counting what comes out so a small file cannot fill memory. */
export interface Zip {
  has(name: string): boolean
  text(name: string): Promise<string>
}

export function openZip(bytes: Uint8Array, limit = XLSX_LIMITS.inflatedBytes): Zip {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // The end record sits before a comment of at most 65,535 bytes.
  let end = -1
  for (let at = bytes.length - 22; at >= 0 && at >= bytes.length - 22 - 0xffff; at--) {
    if (view.getUint32(at, true) === 0x06054b50) {
      end = at
      break
    }
  }
  if (end < 0) throw new XlsxError('broken')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  if (count === 0xffff || at === 0xffffffff) throw new XlsxError('tooLarge')
  const entries = new Map<string, Entry>()
  const names = new TextDecoder()
  for (let i = 0; i < count; i++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) throw new XlsxError('broken')
    const nameLength = view.getUint16(at + 28, true)
    entries.set(names.decode(bytes.subarray(at + 46, at + 46 + nameLength)), {
      flags: view.getUint16(at + 8, true),
      method: view.getUint16(at + 10, true),
      compressed: view.getUint32(at + 20, true),
      offset: view.getUint32(at + 42, true),
    })
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }

  let taken = 0
  function take(length: number) {
    taken += length
    if (taken > limit) throw new XlsxError('tooLarge')
  }

  return {
    has: (name) => entries.has(name),
    async text(name) {
      const entry = entries.get(name)
      if (!entry) throw new XlsxError('broken')
      if (entry.flags & 1) throw new XlsxError('oldOrEncrypted')
      const local = entry.offset
      if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50) throw new XlsxError('broken')
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      if (start + entry.compressed > bytes.length) throw new XlsxError('broken')
      const data = bytes.slice(start, start + entry.compressed)
      if (entry.method === 0) {
        take(data.length)
        return new TextDecoder().decode(data)
      }
      if (entry.method !== 8) throw new XlsxError('broken')
      const parts: Uint8Array[] = []
      let length = 0
      try {
        const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          take(value.length)
          parts.push(value)
          length += value.length
        }
      } catch (error) {
        if (error instanceof XlsxError) throw error
        throw new XlsxError('broken')
      }
      const whole = new Uint8Array(length)
      let filled = 0
      for (const part of parts) {
        whole.set(part, filled)
        filled += part.length
      }
      return new TextDecoder().decode(whole)
    },
  }
}
