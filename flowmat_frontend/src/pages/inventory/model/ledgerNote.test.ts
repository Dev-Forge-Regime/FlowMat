import { afterEach, describe, expect, it } from 'vitest'
import { setLanguageForTest } from '../../../shared/i18n/language'
import { ledgerNote } from './ledgerNote'

afterEach(() => setLanguageForTest('en'))

describe('a note in the stock ledger', () => {
  it.each([
    ['Stock record created', '재고 기록을 만듦'],
    ['Received on PO-0002 from 대한 제당', 'PO-0002 입고, 대한 제당'],
    ['Returned by 서울 상점 on RT-0001 from SH-0001: 주문: 착오', 'RT-0001 고객 반품, 서울 상점, SH-0001에서: 주문: 착오'],
    ['Shipped on SH-0001 for SO-0001 to A$1 상점', 'SH-0001 출하, SO-0001 A$1 상점'],
    ['Released from SO-0001', 'SO-0001에서 풂'],
  ])('is shown in Korean when the service wrote it: %s', (note, shown) => {
    setLanguageForTest('ko')
    expect(ledgerNote(note)).toBe(shown)
  })

  it('stays as typed when a person wrote it, and in English on an English screen', () => {
    setLanguageForTest('ko')
    expect(ledgerNote('moved the broken ones')).toBe('moved the broken ones')
    expect(ledgerNote(null)).toBe('')
    setLanguageForTest('en')
    expect(ledgerNote('Stock count')).toBe('Stock count')
  })
})
