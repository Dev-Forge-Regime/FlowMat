import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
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

  it('says every result an integration run stores in Korean', () => {
    loadServerMessages(table)
    setLanguageForTest('ko')
    // The messages of modules/integration's runs (IntegrationRunService, StockPush, PullRows), with numbers for values.
    const results = [
      "The source answered HTTP 7.",
      "The source could not be read (7).",
      "The source sent no records.",
      "The target answered HTTP 7 when read.",
      "The target could not be read (7).",
      "The target refused the update with HTTP 7.",
      "The target refused the update with HTTP 7",
      "The update was sent",
      "The update may have been sent",
      "7, but reading the target back failed: 9",
      "The update could not be sent (7).",
      "The target does not list it after the update.",
      "The target does not list it; FlowMat has 7.",
      "The target has 7; FlowMat has 9.",
      "The target lists it; FlowMat has no such item.",
      "FlowMat sent 7; the target has 9.",
      "7 of the items the target lists are not in FlowMat.",
      "7 items differ; a run sends at most 9.",
      "Every item already matches the target.",
      "7 items would be sent.",
      "The request mapping does not fit FlowMat's document; nothing was sent.",
      "The update's answer was lost; reading back shows every item sent matches.",
      "The update's answer was lost; 7 of 9 items sent do not match when read back.",
      "7 of 9 items sent do not match after the update.",
      "Every record has a problem; nothing was taken.",
      "7 of 9 records were left out.",
      "The run did not finish; its server may have stopped. What it read may or may not have been saved.",
      "The run stopped on an unexpected error.",
      "The schedule can no longer be read; write it again.",
      "The schedule has no more times.",
      "Switched off after 7 failed runs in a row. The last: 9",
      "The mapping does not fit this record",
      "7 is not a single value",
      "The response has no list of records at 7.",
      "The response has 7 records; a run takes at most 9.",
      'Every item already matches the target. 3 of the items the target lists are not in FlowMat.',
      'Switched off after 3 failed runs in a row. The last: The source answered HTTP 503.',
      'The update may have been sent, but reading the target back failed: The target answered HTTP 500 when read.',
      'The response has no list of records at the top of the response.',
    ]
    // What is left of each once names that stay as they are (HTTP, FlowMat, and the values) are taken out.
    const english = results.map(translateServerMessage)
      .filter((korean) => (korean.replace(/HTTP|FlowMat/g, '').match(/[A-Za-z]{3,}/g) ?? []).length > 0)
    expect(english).toEqual([])
  })

  it('reads a few joined sentences and gives a long message of unknown text back at once', () => {
    loadServerMessages(table)
    setLanguageForTest('ko')
    const three = 'The source sent no records. The schedule has no more times. The run stopped on an unexpected error.'
    expect(translateServerMessage(three)).not.toMatch(/[A-Za-z]{3,}/)

    // Counted rather than timed: at most one look through the templates for each full stop, and one for the whole.
    const looks = vi.spyOn(RegExp.prototype, 'exec')
    translateServerMessage('A note somebody typed.')
    const oneLook = looks.mock.calls.length
    looks.mockClear()
    const long = Array.from({ length: 30 }, (_, index) => `A note somebody typed about line ${index}.`).join(' ')
    expect(translateServerMessage(long)).toBe(long)
    expect(looks.mock.calls.length).toBeLessThanOrEqual(31 * oneLook)
    looks.mockRestore()
  })
})
