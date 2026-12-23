import type { EditorDocument } from '@dev-forge-regime/flowmat-editor'
import { toDxf } from '@dev-forge-regime/flowmat-editor/dxf'

/** A file name from the workflow's name. */
export function fileName(name: string, extension: string): string {
  return `${name.trim().replace(/[\\/:*?"<>|]+/g, '_') || 'drawing'}.${extension}`
}

/** What of a drawing the DXF it writes cannot hold: hatching and line widths are left out, blocks are taken apart. */
export function dxfLosses(document: EditorDocument): ('hatch' | 'line-width' | 'blocks')[] {
  const elements = document.elements.filter((element) => !element.hidden)
  const styles = [...elements, ...(document.blocks ?? []).flatMap((block) => block.elements)]
    .map((element) => ('style' in element ? element.style : undefined))
  const losses: ('hatch' | 'line-width' | 'blocks')[] = []
  if (styles.some((style) => style && 'hatch' in style && style.hatch)) losses.push('hatch')
  if (styles.some((style) => style && 'lineWeight' in style && style.lineWeight !== undefined)
    || document.layers?.some((layer) => layer.lineWeight !== undefined)) losses.push('line-width')
  if (elements.some((element) => element.type === 'insert')) losses.push('blocks')
  return losses
}

export function downloadDxf(document: EditorDocument, name: string) {
  const { dxf } = toDxf(document)
  const url = URL.createObjectURL(new Blob([dxf], { type: 'application/dxf' }))
  const link = window.document.createElement('a')
  link.href = url
  link.download = fileName(name, 'dxf')
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}
