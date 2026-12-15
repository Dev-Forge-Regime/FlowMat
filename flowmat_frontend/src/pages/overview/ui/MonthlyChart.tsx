import { useEffect, useRef, useState, type RefObject } from 'react'
import { t } from '../../../shared/i18n/t'
import { won } from '../../billing/model/billingModel'
import type { MonthTotal } from '../model/overviewModel'

const HEIGHT = 240
const TOP = 20
const BOTTOM = 28
const LEFT = 64
const BAR_GAP = 2

/** The figure's own width, so the drawing is in screen pixels and its text stays the same size on a phone and a wide screen. */
function useWidth(): [RefObject<HTMLElement | null>, number] {
  const ref = useRef<HTMLElement | null>(null)
  const [width, setWidth] = useState(640)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  return [ref, width]
}

/** A round number at or above the largest value, so the top grid line has a plain label. With no value at all, 1 is only a scale: the chart draws no grid line for it, whose labels would pile up on the 0. */
function niceMax(value: number): number {
  if (value <= 0) return 1
  const step = 10 ** Math.floor(Math.log10(value))
  return Math.ceil(value / step) * step
}

/** A bar of height h at x, its top corners rounded and its foot on the baseline. */
function bar(x: number, width: number, height: number, base: number): string {
  if (height <= 0) return ''
  const r = Math.min(4, width / 2, height)
  return `M${x},${base} V${base - height + r} Q${x},${base - height} ${x + r},${base - height} H${x + width - r}`
    + ` Q${x + width},${base - height} ${x + width},${base - height + r} V${base} Z`
}

/**
 * Sales and purchases (supply, whole won) by month on one axis, side by side per month (docs/architecture/adr/ADR-062-overview.md
 * decision 2). A legend names the two series and the latest month is labelled; hovering a month tells both values, and the same
 * numbers are in a table below for anyone the colors do not reach.
 */
export function MonthlyChart({ months }: { months: MonthTotal[] }) {
  const [ref, WIDTH] = useWidth()
  const max = niceMax(Math.max(...months.map((one) => Math.max(one.sales, one.purchases)), 0))
  const plot = HEIGHT - TOP - BOTTOM
  const base = TOP + plot
  const slot = (WIDTH - LEFT) / Math.max(months.length, 1)
  const barWidth = Math.min(28, (slot * 0.6 - BAR_GAP) / 2)
  const scale = (value: number) => (value / max) * plot
  const last = months.length - 1
  return <figure ref={ref} className="overview-chart" style={{ margin: 0 }}>
    <figcaption><strong>{t('Sales and purchases by month')}</strong> · {t('supply amount, won')}</figcaption>
    <ul className="overview-legend" aria-label={t('Legend')}>
      <li><span style={{ background: 'var(--ov-series-1)' }} />{t('Sales')}</li>
      <li><span style={{ background: 'var(--ov-series-2)' }} />{t('Purchases')}</li>
    </ul>
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} width={WIDTH} height={HEIGHT} role="img" aria-label={t('Sales and purchases by month')}>
      {(max > 1 ? [0.5, 1] : []).map((share) => <g key={share}>
        <line x1={LEFT} x2={WIDTH} y1={base - plot * share} y2={base - plot * share} stroke="var(--ov-grid)" strokeWidth={1} />
        <text x={LEFT - 8} y={base - plot * share + 4} textAnchor="end" fontSize={11} fill="var(--ov-muted)">{won(max * share)}</text>
      </g>)}
      <line x1={LEFT} x2={WIDTH} y1={base} y2={base} stroke="var(--ov-muted)" strokeWidth={1} />
      <text x={LEFT - 8} y={base + 4} textAnchor="end" fontSize={11} fill="var(--ov-muted)">0</text>
      {months.map((one, at) => {
        const center = LEFT + slot * at + slot / 2
        const salesX = center - barWidth - BAR_GAP / 2
        const purchaseX = center + BAR_GAP / 2
        return <g key={one.month}>
          <rect className="overview-hit" x={LEFT + slot * at} y={TOP} width={slot} height={plot} fill="transparent" tabIndex={0}>
            <title>{`${one.month} · ${t('Sales')} ${won(one.sales)} · ${t('Purchases')} ${won(one.purchases)}`}</title>
          </rect>
          <g pointerEvents="none">
            <path d={bar(salesX, barWidth, scale(one.sales), base)} fill="var(--ov-series-1)" />
            <path d={bar(purchaseX, barWidth, scale(one.purchases), base)} fill="var(--ov-series-2)" />
            {at === last && one.sales > 0 && <text x={salesX + barWidth / 2} y={base - scale(one.sales) - 4} textAnchor="middle" fontSize={11}
              fill="var(--ov-text)">{won(one.sales)}</text>}
            {at === last && one.purchases > 0 && <text x={purchaseX + barWidth / 2} y={base - scale(one.purchases) - 4} textAnchor="middle"
              fontSize={11} fill="var(--ov-text)">{won(one.purchases)}</text>}
          </g>
          <text x={center} y={HEIGHT - 8} textAnchor="middle" fontSize={11} fill="var(--ov-muted)">{one.month.slice(2).replace('-', '.')}</text>
        </g>
      })}
    </svg>
    <details>
      <summary>{t('Show as a table')}</summary>
      <table aria-label={t('Sales and purchases by month')}>
        <thead><tr><th>{t('Month')}</th><th className="overview-number">{t('Sales')}</th><th className="overview-number">{t('Purchases')}</th></tr></thead>
        <tbody>{months.map((one) => <tr key={one.month}><td>{one.month}</td><td className="overview-number">{won(one.sales)}</td>
          <td className="overview-number">{won(one.purchases)}</td></tr>)}</tbody>
      </table>
    </details>
  </figure>
}
