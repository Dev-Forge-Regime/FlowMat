import { afterEach, describe, expect, it } from 'vitest'
import { setLanguageForTest } from '../../../shared/i18n/language'
import serverMessages from '../../../shared/i18n/serverMessages.ko.json'
import { loadServerMessages } from '../../../shared/i18n/serverMessages'
import { checkText } from './checkText'

/** Every sentence WorkOrderReadinessService writes, with codes that are not Korean words (A, EQ-1, WO-1). */
const MESSAGES = [
  'Work order is in_progress.',
  'Work order is completed; it takes no more runs.',
  'Approve the work order before starting a run.',
  'Choose the workflow the order runs on.',
  'Runs start on workflow revision v3.',
  'The workflow has no published revision; publish one so runs are fixed to a version.',
  'No target item; what the runs produce is not checked.',
  'No target quantity; materials are not checked.',
  'The target quantity has already been produced.',
  'Still to produce: 10.',
  'No BOM; materials are neither planned nor checked.',
  "The work order's BOM no longer exists.",
  'BOM A-1 v2 is draft; approve it first.',
  'BOM A-1 v2 is approved.',
  'Short of A (need 5 kg, available 1), B (need 2 kg, available 0); substitutes in stock: C 1 kg.',
  'Short of A (need 5 kg, available 1). Approved substitutes cover B (need 2 kg, available 0) with C 3 kg; put them in instead.',
  'Approved substitutes cover B (need 2 kg, available 0) with C 3 kg; D (need 1 kg, available 0) with E 1 kg; put them in instead.',
  'Materials for 10 are in stock.',
  'LOT L1 of A expires on 2041-03-05; LOT L2 of B expires on 2041-03-06; and 2 more. Use these first.',
  'Estimated material cost: 1200.',
  'Estimated material cost: 1200 (some materials have no unit cost, so they are left out).',
  'The assigned equipment no longer exists; assign other equipment.',
  'Equipment EQ-1 is inactive; assign other equipment.',
  'Equipment EQ-1 is under maintenance.',
  'Equipment EQ-1 is assigned; set the planned start and end to check its time.',
  "The planned window is longer than 366 days, so Equipment EQ-1's time is not checked.",
  'Equipment EQ-1 has 16 h available in the planned window (2 h down); it has no capacity per hour, so the output is not checked.',
  'Equipment EQ-1 has 16 h available in the planned window.',
  'Equipment EQ-1 needs 20 h at 80% efficiency (with 1 h changeover) for 100 but has only 16 h available in the planned window.',
  'Equipment EQ-1 needs 10 h of the 16 h available in the planned window.',
  'Follows WO-1 on Equipment EQ-1: 30 min changeover from A to B.',
  'Equipment EQ-1 is also planned for WO-1, WO-2 and 2 more in this window.',
  'Equipment EQ-1 runs at most 2 work orders at once and is also planned for WO-1 in this window.',
  'The crew is named; set the planned start and end to check their time.',
  "The planned window is longer than 366 days, so the crew's time is not checked.",
  'Crew in the planned window: kim 16 h, lee 50% of 8 h, park has no shifts set, choi does not work in the planned window.',
  'Also booked at the same time: kim on WO-1 for 3 h, lee on WO-2.',
]

/** English left over once the codes, names and units of the samples are taken out. */
const leftover = (text: string) => text.replace(/\b(BOM|LOT|WO|EQ|A|B|C|D|E|L1|L2|kg|kim|lee|park|choi|v\d+)\b/g, '').match(/[A-Za-z]{2,}/g)

describe('checkText', () => {
  afterEach(() => setLanguageForTest('en'))

  it('says every readiness sentence in Korean', () => {
    setLanguageForTest('ko')
    const left = MESSAGES.map((message) => [message, checkText(message)] as const).filter(([, korean]) => leftover(korean))
    expect(left).toEqual([])
  })

  it('leaves the English screen as the server wrote it', () => {
    setLanguageForTest('en')
    expect(MESSAGES.map(checkText)).toEqual(MESSAGES)
  })

  it('says why runs start without steps in Korean too', () => {
    setLanguageForTest('ko')
    loadServerMessages(serverMessages)
    expect(leftover(checkText('Runs will start without process steps: Published revision has no executable graph.'))).toBeNull()
  })

  it('keeps a sentence it does not know', () => {
    setLanguageForTest('ko')
    expect(checkText('Something new.')).toBe('Something new.')
  })
})
