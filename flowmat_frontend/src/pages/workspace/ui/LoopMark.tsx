import { t } from '../../../shared/i18n/t'

/** On a process on a loop; where the loop is entered, with how many passes a run makes at most (ADR-086 decision 7). */
export function NodeLoopMark({ passes }: { passes: number | null }) {
  const label = passes === null ? t('On a loop') : t('Loop: up to {passes} passes', { passes })
  return (
    <span role="img" aria-label={label} title={label} className="canvas-loop-mark canvas-loop-mark--node">
      {passes === null ? '↻' : `↻ ${t('up to {passes} passes', { passes })}`}
    </span>
  )
}

/** On a connection of a loop, beside its middle. */
export function EdgeLoopMark({ x, y }: { x: number; y: number }) {
  return (
    <span role="img" aria-label={t('Connection on a loop')} title={t('Connection on a loop')}
      className="canvas-loop-mark canvas-loop-mark--edge nodrag nopan"
      style={{ transform: `translate(-200%, -50%) translate(${x}px,${y}px)` }}>↻</span>
  )
}
