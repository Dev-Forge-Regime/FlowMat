const WEIGHTS = [1, 3, 7, 1, 3, 7, 1, 3, 5]

/** The ten digits of a Korean business number typed with or without hyphens and spaces; null when it is not ten digits. */
export function businessNumberDigits(typed: string): string | null {
  const digits = typed.replace(/[\s-]/g, '')
  return /^[0-9]{10}$/.test(digits) ? digits : null
}

/** Whether ten digits end in their check digit, as the server checks it (docs/architecture/adr/ADR-051-partner.md decision 2). */
export function validBusinessNumber(digits: string): boolean {
  if (!/^[0-9]{10}$/.test(digits)) return false
  const d = [...digits].map(Number)
  const sum = WEIGHTS.reduce((total, weight, i) => total + d[i] * weight, 0) + Math.floor((d[8] * 5) / 10)
  return (10 - (sum % 10)) % 10 === d[9]
}

/** 123-45-67890. */
export function formattedBusinessNumber(digits: string): string {
  return `${digits.slice(0, 3)}-${digits.slice(3, 5)}-${digits.slice(5)}`
}
