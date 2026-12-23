import type { EditorDocument } from '@dev-forge-regime/flowmat-editor'
import { toDxf } from '@dev-forge-regime/flowmat-editor/dxf'
import { t } from '../../../shared/i18n/t'

/** A file name from the workflow's name. */
export function fileName(name: string, extension: string): string {
  return `${name.trim().replace(/[\\/:*?"<>|]+/g, '_') || 'drawing'}.${extension}`
}

/** What the file does not hold as it was, by the writer's reason. */
const LOSSES: Record<string, (count: number) => string> = {
  'left-out': (count) => t('{count} elements DXF has no form for', { count }),
  'hidden-left-out': (count) => t('{count} hidden elements', { count }),
  'group-left-out': (count) => t('{count} groups', { count }),
  'arrowhead-left-out': (count) => t('{count} line arrowheads', { count }),
  'opacity-left-out': (count) => t('transparency of {count} elements', { count }),
  'attribute-name-changed': (count) => t('{count} renamed attributes', { count }),
  'layer-renamed': (count) => t('{count} renamed layers', { count }),
  'ellipse-as-polyline': (count) => t('{count} ellipses written as polylines', { count }),
  'hatch-left-out': (count) => t('hatching of {count} shapes', { count }),
  'block-exploded': (count) => t('{count} blocks taken apart', { count }),
  'drawing-scale': () => t('the drawing scale'),
}

export function describeLosses(skipped: Readonly<Record<string, number>>): string {
  return Object.entries(skipped).map(([reason, count]) => LOSSES[reason]?.(count) ?? `${reason} × ${count}`).join(', ')
}

/** Saves the drawing as DXF (UTF-8, as a Blob writes a string) and says what the file does not hold as it was. */
export function downloadDxf(document: EditorDocument, name: string): string {
  const { dxf, skipped } = toDxf(document)
  const url = URL.createObjectURL(new Blob([dxf], { type: 'application/dxf' }))
  const link = window.document.createElement('a')
  link.href = url
  link.download = fileName(name, 'dxf')
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
  return describeLosses(skipped)
}
