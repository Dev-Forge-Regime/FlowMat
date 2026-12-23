import { toPrintHtml, toSvgSheet, type EditorDocument, type PaperSize } from '@dev-forge-regime/flowmat-editor'
import { decodeDxf, fromDxf, toDxf } from '@dev-forge-regime/flowmat-editor/dxf'

/** A file name from the workflow's name. */
export function fileName(name: string, extension: string): string {
  return `${name.trim().replace(/[\\/:*?"<>|]+/g, '_') || 'drawing'}.${extension}`
}

/** Saves the drawing as DXF and returns what DXF could not hold as it is. */
export function downloadDxf(document: EditorDocument, name: string) {
  const { dxf, notes } = toDxf(document)
  const url = URL.createObjectURL(new Blob([dxf], { type: 'application/dxf' }))
  const link = window.document.createElement('a')
  link.href = url
  link.download = fileName(name, 'dxf')
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
  return notes
}

export interface PrintChoice {
  paper: PaperSize
  landscape: boolean
  /** The n of 1:n; undefined fills the paper. */
  scale: number | undefined
}

function sheet(document: EditorDocument, { paper, landscape, scale }: PrintChoice) {
  return toSvgSheet(document, { paper, orientation: landscape ? 'landscape' : 'portrait', scale })
}

export function fitsPaper(document: EditorDocument, choice: PrintChoice): boolean {
  return sheet(document, choice).fits
}

/** Prints the sheet from a frame of its own, so that only the drawing prints. */
export function printDrawing(document: EditorDocument, choice: PrintChoice, title: string) {
  const frame = window.document.createElement('iframe')
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
  frame.srcdoc = toPrintHtml(sheet(document, choice), title)
  frame.onload = () => {
    frame.contentWindow!.onafterprint = () => frame.remove()
    frame.contentWindow!.print()
  }
  window.document.body.appendChild(frame)
}

/** Before a file is read into memory; a byte is at least a third of a character, and the reader takes 30 million. */
const MAX_DXF_BYTES = 90_000_000

/** The drawing a DXF file holds, and what of the file was not read, counted by type. */
export async function readDxf(file: File): Promise<{ document: EditorDocument; skipped: string }> {
  if (file.size > MAX_DXF_BYTES) throw new Error('The file is too large.')
  const { document, skipped } = fromDxf(decodeDxf(new Uint8Array(await file.arrayBuffer())))
  return { document, skipped: Object.entries(skipped).map(([type, count]) => `${type} × ${count}`).join(', ') }
}
