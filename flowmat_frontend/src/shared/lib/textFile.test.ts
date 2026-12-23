import { describe, expect, it } from 'vitest'
import { decodeText, readText, TextEncodingError } from './textFile'

const file = (bytes: number[] | Uint8Array<ArrayBuffer>) => new File([new Uint8Array(bytes)], 'a.csv')
const utf8 = (text: string) => new TextEncoder().encode(text)
// "item_code,이름" as CP949. Syllables beyond KS X 1001 are checked in the browser spec: Node's decoder lacks them.
const cp949 = [...utf8('item_code,'), 0xc0, 0xcc, 0xb8, 0xa7]
const utf16 = (text: string, big: boolean) => {
  const bytes = new Uint8Array(2 + text.length * 2)
  const view = new DataView(bytes.buffer)
  view.setUint16(0, 0xfeff, !big)
  for (let i = 0; i < text.length; i++) view.setUint16(2 + i * 2, text.charCodeAt(i), !big)
  return bytes
}

describe('reading a text file', () => {
  it('gives a UTF-8 file exactly as file.text() did, with or without a byte order mark', async () => {
    for (const bytes of [utf8('item_code,이름\r\n00123,갂 ü €\n'), utf8('\uFEFFa,b'), utf8('a,\uFFFD'), utf8('')]) {
      expect(await readText(file(bytes))).toBe(await file(bytes).text())
    }
  })

  it('reads CP949, as Korean Excel saves CSV', async () => {
    expect(await readText(file(cp949))).toBe('item_code,이름')
  })

  it('reads UTF-16 by its byte order mark', async () => {
    expect(await readText(file(utf16('코드,1', false)))).toBe('코드,1')
    expect(await readText(file(utf16('코드,1', true)))).toBe('코드,1')
  })

  it('refuses bytes that are none of these instead of replacing them', async () => {
    await expect(readText(file([0x61, 0xff, 0xff, 0x62]))).rejects.toBeInstanceOf(TextEncodingError)
    expect(() => decodeText(new Uint8Array([0xff, 0xfe, 0x41]))).toThrow(TextEncodingError)
  })
})
