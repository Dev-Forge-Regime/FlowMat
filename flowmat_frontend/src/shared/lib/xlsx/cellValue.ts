/** The text a stored cell value stands for (ADR-091): what was typed or worked out, not how wide it is shown. */

/** A number as a plain decimal. Excel keeps 15 significant digits, so longer binary tails are not part of the value. */
export function numberText(raw: string): string {
  const stored = raw.trim()
  if (/^-?\d+$/.test(stored)) return stored
  if (/^-?\d+\.\d+$/.test(stored) && stored.replace(/^-?0*\.?0*/, '').replace('.', '').length <= 15) return stored
  const value = Number(stored)
  if (!Number.isFinite(value) || stored === '') return stored
  const [mantissa, exponent = '0'] = value.toExponential(14).split('e')
  const sign = mantissa.startsWith('-') ? '-' : ''
  const digits = mantissa.replace(/[-.]/g, '').replace(/0+$/, '') || '0'
  const point = Number(exponent) + 1
  if (digits === '0') return '0'
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`
  if (point >= digits.length) return sign + digits + '0'.repeat(point - digits.length)
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`
}

export interface CellFormat {
  date: boolean
  time: boolean
  /** The width of a zero-padded whole number format such as 00000; 0 when it is not one. */
  padded: number
}

const PLAIN: CellFormat = { date: false, time: false, padded: 0 }

export function cellFormat(id: number, code: string | undefined): CellFormat {
  if (code === undefined) {
    // Built-in formats; 27-36 and 50-58 are the dates of Korean, Japanese and Chinese Excel.
    if ((id >= 14 && id <= 17) || (id >= 27 && id <= 31) || id === 36 || (id >= 50 && id <= 54) || id >= 57 && id <= 58) {
      return { date: true, time: false, padded: 0 }
    }
    if ((id >= 18 && id <= 21) || (id >= 32 && id <= 35) || (id >= 45 && id <= 47) || id === 55 || id === 56) {
      return { date: false, time: true, padded: 0 }
    }
    return id === 22 ? { date: true, time: true, padded: 0 } : PLAIN
  }
  const section = code.split(';')[0]
  // An elapsed time such as [h]:mm is a length, not a moment.
  if (/\[(h+|m+|s+)\]/i.test(section)) return PLAIN
  const bare = section.replace(/"[^"]*"|\[[^\]]*\]|\\.|_.|\*./g, '')
  if (/^0{2,}$/.test(bare)) return { date: false, time: false, padded: bare.length }
  const time = /[hs]/i.test(bare)
  const date = /[yd]/i.test(bare) || (!time && /m/i.test(bare))
  return date || time ? { date, time, padded: 0 } : PLAIN
}

const two = (value: number) => String(value).padStart(2, '0')

/** An Excel day serial as yyyy-mm-dd, with the time when the format shows one. */
function momentText(serial: number, format: CellFormat, date1904: boolean): string {
  let days = Math.floor(serial)
  let seconds = Math.round((serial - days) * 86_400)
  if (seconds === 86_400) {
    days += 1
    seconds = 0
  }
  const clock = `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`
  if (!format.date) return clock
  // The 1900 system counts a 29 February 1900 that never was: days before it start one day later.
  const start = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, days < 60 ? 31 : 30)
  const day = !date1904 && days === 60 ? '1900-02-29' : new Date(start + days * 86_400_000).toISOString().slice(0, 10)
  return format.time ? `${day} ${clock}` : day
}

export function numericCellText(raw: string, format: CellFormat, date1904: boolean): string {
  const value = Number(raw)
  if ((format.date || format.time) && raw.trim() !== '' && value >= 0 && value < 2_958_466) {
    return momentText(value, format, date1904)
  }
  const text = numberText(raw)
  return format.padded && /^\d+$/.test(text) ? text.padStart(format.padded, '0') : text
}

/** Excel writes characters XML cannot hold as _xHHHH_. */
export const unescapeExcel = (value: string) =>
  value.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16)))
