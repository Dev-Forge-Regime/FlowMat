import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { setLanguageForTest } from './language'
import { loadServerMessages, translateServerMessage } from './serverMessages'

const text = readFileSync(new URL('./serverMessages.ko.json', import.meta.url), 'utf8')
const table = JSON.parse(text) as Record<string, string>

afterEach(() => setLanguageForTest('en'))

describe('server messages in Korean', () => {
  it('translates whole messages and fills values back into templates', () => {
    loadServerMessages(table)
    setLanguageForTest('ko')
    expect(translateServerMessage('Say why the money goes back.')).toBe('돌려주는 이유를 적으세요.')
    expect(translateServerMessage('Only 3,000 of RCV-0001 is on no invoice; refund at most that.'))
      .toBe('RCV-0001 가운데 전표에 없는 돈은 3,000뿐입니다. 그 이하로 환불하세요.')
    expect(translateServerMessage('Not enough available stock: 4 available, 10 needed.')).toBe('가용 재고가 부족합니다: 가용 4, 필요 10.')
    expect(translateServerMessage('limit must be between 1 and 500.')).toBe('limit은 1에서 500 사이여야 합니다.')
    expect(translateServerMessage('Too many items match; type more of the code or name.')).toBe('맞는 품목이 너무 많습니다. 코드나 이름을 더 적으세요.')
    expect(translateServerMessage('Raw milk is short by 34.0564 kg.')).toBe('Raw milk이(가) 34.0564 kg 부족합니다.')
  })

  it('prefers the most specific template, keeps unknown messages and stays English in English', () => {
    loadServerMessages(table)
    setLanguageForTest('ko')
    expect(translateServerMessage('SO-0001 is cancelled; nothing on it can come back.')).toBe('SO-0001은(는) 취소되어 돌아올 것이 없습니다.')
    expect(translateServerMessage('Something nobody wrote.')).toBe('Something nobody wrote.')
    expect(translateServerMessage('Move stock to A1.')).toBe('Move stock to A1.')
    setLanguageForTest('en')
    expect(translateServerMessage('Say why the money goes back.')).toBe('Say why the money goes back.')
  })

  it('has each English message once', () => {
    // Read as JSON, a key written twice keeps only its last line, so the lines themselves are looked at.
    const keys = [...text.matchAll(/^\s*("(?:[^"\\]|\\.)*")\s*:/gm)].map((line) => JSON.parse(line[1]) as string)
    expect(keys.filter((key, at) => keys.indexOf(key) !== at)).toEqual([])
    expect(keys).toHaveLength(Object.keys(table).length)
  })

  it('has the same values in every Korean line as in its English template', () => {
    for (const [english, korean] of Object.entries(table)) {
      const slots = (text: string) => [...new Set(text.match(/\{\d+\}/g) ?? [])].sort()
      expect(slots(korean), english).toEqual(slots(english))
    }
  })
})
