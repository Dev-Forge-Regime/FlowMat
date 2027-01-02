import { currentLanguage } from '../../../shared/i18n/language'

/** The notes the service writes into the stock ledger by itself, which are kept in English. */
const WRITTEN: [RegExp, string][] = [
  [/^Stock record created$/, '재고 기록을 만듦'],
  [/^Stock record adjusted$/, '재고 기록을 고침'],
  [/^Imported stock$/, '파일로 넣은 재고'],
  [/^Expired stock written off$/, '기한이 지난 재고 폐기'],
  [/^Issued first-expiring first$/, '기한이 이른 것부터 출고'],
  [/^Reserved first-expiring first$/, '기한이 이른 것부터 예약'],
  [/^Received on (\S+) from (.+)$/, '$1 입고, $2'],
  [/^Returned to (.+?) on (\S+): (.+)$/, '$2 공급처 반품, $1: $3'],
  [/^Shipped on (\S+) for (\S+) to (.+)$/, '$1 출하, $2 $3'],
  [/^Returned by (.+?) on (\S+) from (\S+): (.+)$/, '$2 고객 반품, $1, $3에서: $4'],
  [/^Held for (\S+) line (\d+) \((.+)\)$/, '$1 $2번 줄에 잡아 둠, $3'],
  [/^Released from (\S+): (.+)$/, '$1에서 풂: $2'],
  [/^Released from (\S+)$/, '$1에서 풂'],
  [/^Released after the receipt checks of LOT (.+)$/, 'LOT $1 입고 점검 뒤 풂'],
  [/^Recall of LOT (.+?): (.+)$/, 'LOT $1 회수: $2'],
  [/^Moved to (.+)$/, '$1(으)로 옮김'],
  [/^Moved from (.+)$/, '$1에서 옮김'],
  [/^Stock count: (.+)$/, '재고 실사: $1'],
  [/^Stock count$/, '재고 실사'],
  [/^Task (\S+)$/, '창고 작업 $1'],
]

/** A ledger note in the screens' language; one a person typed stays as typed. */
export function ledgerNote(note: string | null | undefined): string {
  if (!note || currentLanguage() !== 'ko') return note ?? ''
  for (const [pattern, korean] of WRITTEN) {
    // As a function, so that a $ in a name is not read as part of the template.
    const found = pattern.exec(note)
    if (found) return korean.replace(/\$(\d)/g, (_, at: string) => found[Number(at)])
  }
  return note
}
