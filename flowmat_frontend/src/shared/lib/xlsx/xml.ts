import { XlsxError } from './errors'

export interface XmlHandler {
  open(name: string, attributes: Record<string, string>): void
  close(name: string): void
  text(value: string): void
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (whole, name: string) => {
    if (name[0] !== '#') return ENTITIES[name] ?? whole
    const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

/** The name without its namespace prefix. */
const local = (name: string) => name.slice(name.indexOf(':') + 1)

/**
 * Walks the XML of a workbook part. A document type is refused, so no entity is ever declared or fetched: only the five
 * predefined ones and character references are read.
 */
export function walkXml(source: string, handler: XmlHandler): void {
  const xml = source.replace(/\r\n?/g, '\n')
  let at = 0
  const until = (mark: string, from: number) => {
    const found = xml.indexOf(mark, from)
    if (found < 0) throw new XlsxError('broken')
    return found
  }
  while (at < xml.length) {
    const tag = xml.indexOf('<', at)
    if (tag < 0) break
    if (tag > at) handler.text(decode(xml.slice(at, tag)))
    if (xml.startsWith('<!--', tag)) {
      at = until('-->', tag + 4) + 3
    } else if (xml.startsWith('<![CDATA[', tag)) {
      const end = until(']]>', tag + 9)
      handler.text(xml.slice(tag + 9, end))
      at = end + 3
    } else if (xml.startsWith('<?', tag)) {
      at = until('?>', tag + 2) + 2
    } else if (xml.startsWith('<!', tag)) {
      throw new XlsxError('broken')
    } else {
      // A '>' may stand inside a quoted attribute value.
      let end = tag + 1
      let quote = ''
      while (end < xml.length && (quote || xml[end] !== '>')) {
        const char = xml[end]
        if (quote) quote = char === quote ? '' : quote
        else if (char === '"' || char === "'") quote = char
        end++
      }
      if (end >= xml.length) throw new XlsxError('broken')
      let body = xml.slice(tag + 1, end)
      at = end + 1
      if (body.startsWith('/')) {
        handler.close(local(body.slice(1).trim()))
        continue
      }
      const selfClosing = body.endsWith('/')
      if (selfClosing) body = body.slice(0, -1)
      const name = local(/^[^\s]+/.exec(body)?.[0] ?? '')
      const attributes: Record<string, string> = {}
      for (const match of body.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        // r:id and id stay apart: a sheet has both sheetId and the relationship's r:id.
        attributes[match[1]] = decode(match[2] ?? match[3])
      }
      handler.open(name, attributes)
      if (selfClosing) handler.close(name)
    }
  }
}
