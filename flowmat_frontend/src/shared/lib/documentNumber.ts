function parts(number: string): { text: string; digits: string } {
  let from = number.length
  while (from > 0 && number[from - 1] >= '0' && number[from - 1] <= '9') from -= 1
  return { text: number.slice(0, from), digits: number.slice(from).replace(/^0+/, '') }
}

/**
 * Orders document numbers such as SO-0001, lowest first, as the server does (DocumentNumbers.java). They are padded to four
 * digits, so as text SO-10000 comes before SO-9999; here the digits at the end count as a number, of any length.
 */
export function compareDocumentNumbers(one: string, other: string): number {
  const left = parts(one)
  const right = parts(other)
  return left.text.localeCompare(right.text) || left.digits.length - right.digits.length
    || left.digits.localeCompare(right.digits) || one.localeCompare(other)
}
