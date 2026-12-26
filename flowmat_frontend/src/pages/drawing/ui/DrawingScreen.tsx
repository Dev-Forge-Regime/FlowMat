// The drawing of one workflow once it is loaded: the editor (or the viewer), its save state and what needs a decision.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useBlocker } from 'react-router-dom'
import {
  fitCamera,
  toSvgFragment,
  type EditorDocument,
  type LengthUnit,
  type ReferenceBox,
} from '@dev-forge-regime/flowmat-editor'
import { DraftingEditor, type DraftingHistory } from '@dev-forge-regime/flowmat-editor/react'
import { ko } from '@dev-forge-regime/flowmat-editor/locales/ko'
import type { DxfImportResult } from '@dev-forge-regime/flowmat-editor/dxf'
import type { ServerEditorDocument } from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import { currentLanguage } from '../../../shared/i18n/language'
import { t } from '../../../shared/i18n/t'
import { NewerDrawingError } from '../../../entities/editor-document/model/newerDrawing'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { askConfirm } from '../../../shared/ui/ask'
import { overSaveLimit, type SaveLimit } from '../../../entities/editor-document/model/drawingMerge'
import { DrawingSaver, type DrawingApi, type DrawingState, type SaveStatus } from '../model/drawingSaver'
import { drawingPreferences } from '../model/drawingPreferences'
import { downloadDxf } from '../model/drawingFiles'
import { useLiveDrawing } from '../model/useLiveDrawing'
import './drawing.css'

interface Props {
  workflowId: string
  api: DrawingApi
  loaded: ServerEditorDocument
  title: string
  /** Back to the workflow's canvas. */
  back: string
  canEdit: boolean
  /** The workflow's process boxes, outlined in the drawing to draw and dimension to. They are not part of it. */
  processes: readonly ReferenceBox[]
  /** Whose view settings (grid snap) are kept in this browser. */
  userId: string
}

const UNITS: LengthUnit[] = ['mm', 'cm', 'm', 'in', 'ft']

export function DrawingScreen(props: Props) {
  const stage = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)

  // The editor is made once there is a size to give it, and then measured again inside its own drawing area.
  const waiting = size === null
  // The drawing area's own size is the surface's coordinate system, so a unit on screen is a pixel.
  useLayoutEffect(() => {
    const element = stage.current
    if (!element) return
    const measure = () => {
      const area = element.querySelector('.flowmat-drafting-canvas') ?? element
      const { width, height } = area.getBoundingClientRect()
      if (width > 0 && height > 0) {
        setSize((was) => was && Math.abs(was.width - width) < 1 && Math.abs(was.height - height) < 1
          ? was : { width: Math.round(width), height: Math.round(height) })
      }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    const area = element.querySelector('.flowmat-drafting-canvas')
    if (area) observer.observe(area)
    return () => observer.disconnect()
  }, [waiting])

  return (
    <div className="drawing-page">
      <div className={`drawing-stage${props.canEdit ? ' drawing-stage--edit' : ''}`} ref={stage}>
        {size && <Drawing {...props} size={size} />}
      </div>
    </div>
  )
}

/** A new drawing is in millimetres, as a floor plan is; this is stored with the first thing drawn. */
function openedDocument(document: ServerEditorDocument): EditorDocument {
  return document.elements.length === 0 && !document.units ? { ...document, units: 'mm' } : document
}

/**
 * An id for something drawn here. Random, so that two people drawing at once do not make the same one; the `x` keeps it
 * apart from the canvas's numbered ids. (`crypto.randomUUID` is missing outside secure contexts.)
 */
function newElementId(kind: string): string {
  return `${kind}-x${Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) => byte.toString(16).padStart(2, '0')).join('')}`
}

/** All of the drawing, or for an empty one the process boxes, or else the top left at full size. */
function openingCamera(document: ServerEditorDocument, processes: readonly ReferenceBox[], width: number, height: number) {
  const { bounds } = toSvgFragment(document.elements, { layers: document.layers, blocks: document.blocks })
  if (bounds) return fitCamera(bounds, width, height)
  if (processes.length === 0) return { x: 0, y: 0, zoom: 1 }
  const x = Math.min(...processes.map((box) => box.x))
  const y = Math.min(...processes.map((box) => box.y))
  return fitCamera({ x, y, width: Math.max(...processes.map((box) => box.x + box.width)) - x,
    height: Math.max(...processes.map((box) => box.y + box.height)) - y }, width, height)
}

function Drawing({ workflowId, api, loaded, title, back, canEdit, processes, userId, size }: Props & { size: { width: number; height: number } }) {
  const [saver] = useState(() => new DrawingSaver(api, loaded, openedDocument(loaded), !canEdit))
  const editorRef = useRef<HTMLDivElement>(null)
  const history = useRef<DraftingHistory>(null)
  const state = useSyncExternalStore(saver.subscribe, saver.snapshot)
  const [notice, setNotice] = useState<string | null>(null)
  const unsaved = canEdit && state.status !== 'saved'
  const [grid, setGrid] = useState(() => drawingPreferences.grid(userId))

  // A block being edited is the editor's alone until it is closed: the drawing saved does not hold it.
  const blockUnsaved = useCallback(() => editorRef.current?.querySelector('[data-unsaved]') != null, [])
  useLeaveWarning(unsaved, saver, blockUnsaved)
  useLiveDrawing(workflowId, saver, editorRef)

  // Someone else's change goes into the editor's undo history too, so it keeps my steps and never takes back theirs.
  useEffect(() => {
    saver.onMerge = (document) => history.current?.merge(document)
    return () => { saver.onMerge = null }
  }, [saver])

  // Open with the whole drawing in view, in the room the drawing area really has under the tools.
  useLayoutEffect(() => {
    const area = editorRef.current?.querySelector('.flowmat-drafting-canvas')?.getBoundingClientRect()
    if (area && area.width > 0 && area.height > 0) saver.look(openingCamera(loaded, processes, area.width, area.height))
  }, [saver, loaded, processes])

  const edit = useCallback((document: EditorDocument) => { void saver.edit(document) }, [saver])

  // Someone saved it with a newer screen: nothing can be saved from here any more, so nothing more is edited.
  const outdated = state.failure === new NewerDrawingError().message
  const exportDxf = useCallback(() => {
    const losses = downloadDxf(saver.snapshot().document, title)
    setNotice(losses ? `${t('Not in the DXF file as it was')}: ${losses}` : null)
  }, [saver, title])

  /** A change of the drawing's own settings, as one step that can be undone. */
  function set<K extends 'units' | 'drawingScale'>(key: K, value: EditorDocument[K]) {
    const next = { ...saver.snapshot().document, [key]: value }
    if (value === undefined) delete next[key]
    history.current?.commit(next)
  }

  /**
   * Asked by the editor before an opened DXF file replaces the drawing. A file nothing could be read from, or one the
   * server would refuse, leaves the drawing as it is.
   */
  function beforeImport({ document: read, skipped, approximated }: DxfImportResult): boolean | Promise<boolean> {
    setNotice(null)
    const counted = (label: string, counts: Record<string, number>) => {
      const list = Object.entries(counts).map(([type, count]) => `${type} × ${count}`)
      return list.length > 0 ? `${label}: ${list.join(', ')}` : ''
    }
    const lost = [counted(t('Not read'), skipped), counted(t('Read approximately'), approximated)].filter(Boolean)
    // A file may hold only sheets of paper.
    if (read.elements.length === 0 && !read.layouts?.length) {
      setNotice([t('Nothing in this file could be read, so the drawing was left as it was.'), ...lost].join(' '))
      return false
    }
    const tooLarge = overSaveLimit(read)
    if (tooLarge) {
      setNotice(`${t('This file was not opened.')} ${limitWords(tooLarge)}`)
      return false
    }
    const { elements, layouts } = saver.snapshot().document
    return (elements.length === 0 && !layouts?.length)
      || askConfirm({ message: [t('Opening a DXF file replaces the whole drawing. Continue?'), ...lost].join('\n'),
        action: t('Replace the drawing'), danger: true })
  }

  return (
    <>
      <header className="drawing-head">
        <Link to={back} className="drawing-head__back"><span aria-hidden="true">← </span>{t('Workflow')}</Link>
        <h1>{t('Drawing')} · {title}</h1>
        {canEdit
          ? <SaveState status={state.status} />
          : (
            <>
              <span className="drawing-head__note">{t('You can view, print and export this drawing.')}</span>
              <div className="drawing-head__settings">
                <button type="button" onClick={exportDxf}>{t('Export DXF')}</button>
              </div>
            </>
          )}
        {canEdit && (
          <div role="group" aria-label={t('Drawing settings')} className="drawing-head__settings">
            <label>
              {t('Units')}{' '}
              <select value={state.document.units ?? ''} onChange={(event) =>
                set('units', (event.target.value || undefined) as LengthUnit | undefined)}>
                <option value="">—</option>
                {UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
              </select>
            </label>
            <ScaleField value={state.document.drawingScale}
              onChange={(scale) => set('drawingScale', scale)} />
            <button type="button" onClick={exportDxf}>{t('Export DXF')}</button>
          </div>
        )}
      </header>
      {canEdit
        ? <Attention state={state} saver={saver} onExportDxf={exportDxf} />
        : <ReaderAttention state={state} />}
      {notice && <p className="drawing-notice" role="status">{notice}</p>}
      <div ref={editorRef} className="drawing-editor">
        <DraftingEditor document={state.document} onChange={edit} width={size.width} height={size.height}
          readOnly={!canEdit || outdated} onImport={beforeImport} references={processes} historyRef={history}
          nextId={newElementId} layouts grid={grid} onGridChange={(next) => {
            setGrid(next)
            drawingPreferences.keepGrid(userId, next)
          }}
          // The editor brings its own Korean; in English it shows its own words.
          {...(currentLanguage() === 'ko' ? ko.editor : null)} />
      </div>
    </>
  )
}

/** The drawing's 1:n, taken when the field is left or Enter is pressed. */
function ScaleField({ value, onChange }: { value: number | undefined; onChange: (scale: number | undefined) => void }) {
  return (
    <label>
      {t('Scale 1:')}{' '}
      <input
        key={value ?? ''}
        size={5}
        inputMode="decimal"
        defaultValue={value ?? ''}
        onBlur={(event) => {
          const text = event.target.value.trim()
          const scale = text === '' ? undefined : Number(text)
          if (scale !== undefined && !(scale > 0 && Number.isFinite(scale))) event.target.value = String(value ?? '')
          else if (scale !== value) onChange(scale)
        }}
        onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
      />
    </label>
  )
}

function SaveState({ status }: { status: SaveStatus }) {
  const words = { saved: t('Saved'), saving: t('Saving…'), failed: t('Not saved'), conflict: t('Conflict') }
  const tones = { saved: 'good', saving: 'doing', failed: 'bad', conflict: 'warn' } as const
  return (
    <span className="drawing-head__state" role="status" aria-label={t('Save state')}>
      <StatusMark tone={tones[status]}>{words[status]}</StatusMark>
    </span>
  )
}

function isSaveLimit(failure: unknown): boolean {
  return failure === 'blocks-too-large' || failure === 'layouts-too-large' || failure === 'layers-too-large'
    || failure === 'drawing-too-large'
}

function limitWords(limit: SaveLimit): string {
  if (limit === 'blocks-too-large') return t('The blocks of the drawing are larger than the 2 MiB it can hold.')
  if (limit === 'layouts-too-large') return t('The layouts of the drawing are larger than the 2 MiB they can take.')
  if (limit === 'drawing-too-large') return t('The drawing is larger than the 16 MiB it can hold.')
  return t('The layers and layer settings of the drawing are larger than the 256 KiB it can hold.')
}

/** What both changed, in words: how many shapes, and which of the drawing's settings. */
function conflictWords(conflicts: readonly string[]): string {
  const settings: Record<string, string> = { units: t('units'), drawingScale: t('scale'), layers: t('layers'),
    blocks: t('blocks'), dimensionStyles: t('dimension styles'),
    layouts: t('layouts'), extra: t('other settings') }
  const shapes = conflicts.filter((conflict) => !(conflict in settings)).length
  return [...(shapes > 0 ? [t('shapes: {count}', { count: shapes })] : []),
    ...conflicts.filter((conflict) => conflict in settings).map((conflict) => settings[conflict])].join(', ')
}

/** What happened to a save and what can be done about it; the drawing on screen stays meanwhile. */
function Attention({ state, saver, onExportDxf }: { state: DrawingState; saver: DrawingSaver; onExportDxf: () => void }) {
  const [dismissed, setDismissed] = useState(0)
  if (state.status === 'conflict') {
    return (
      <div className="drawing-alert" role="alert">
        <p>
          {t('Someone else changed the same part of this drawing. Your drawing is still on screen and is not saved.')}
          {' '}({conflictWords(state.conflicts)}){state.failure ? ` ${state.failure}` : ''}
        </p>
        <button type="button" onClick={() => {
          void askConfirm({ message: t('Save your drawing over theirs? Their changes are lost.'), action: t('Save mine over theirs'),
            danger: true }).then((yes) => { if (yes) void saver.overwrite() })
        }}>{t('Save mine over theirs')}</button>
        <button type="button" onClick={() => {
          void askConfirm({ message: t('Show their drawing? Your unsaved changes are lost.'), action: t('Discard mine and show theirs'),
            danger: true }).then((yes) => { if (yes) void saver.reload() })
        }}>{t('Discard mine and show theirs')}</button>
        <button type="button" onClick={onExportDxf}>{t('Export DXF')}</button>
      </div>
    )
  }
  if (state.status === 'failed' && state.failure === new NewerDrawingError().message) {
    return (
      <div className="drawing-alert" role="alert">
        <p>{state.failure}</p>
        <button type="button" onClick={() => window.location.reload()}>{t('Reload the page')}</button>
        <button type="button" onClick={onExportDxf}>{t('Export DXF')}</button>
      </div>
    )
  }
  if (state.status === 'failed') {
    const tooLarge = isSaveLimit(state.failure)
    return (
      <div className="drawing-alert" role="alert">
        <p>
          {tooLarge
            ? `${limitWords(state.failure as SaveLimit)} ${t('It cannot be saved: undo, or remove some of it.')}`
            : `${state.failure} ${t('Your drawing is still on screen.')}`}
        </p>
        {!tooLarge && <button type="button" onClick={() => void saver.save()}>{t('Save again')}</button>}
        <button type="button" onClick={onExportDxf}>{t('Export DXF')}</button>
      </div>
    )
  }
  if (state.merged > dismissed) {
    return (
      <div className="drawing-notice" role="status">
        {t('Changes someone else saved were added to your drawing.')}{' '}
        {state.unitsTaken && `${t('The drawing is now in {unit}.', { unit: state.unitsTaken })} `}
        <button type="button" onClick={() => setDismissed(state.merged)}>{t('OK')}</button>
      </div>
    )
  }
  return null
}

/** Why someone who may only read no longer sees what others save; there is nothing of theirs to save or discard. */
function ReaderAttention({ state }: { state: DrawingState }) {
  if (state.status !== 'failed') return null
  return (
    <div className="drawing-alert" role="alert">
      <p>{state.failure}</p>
      {state.failure === new NewerDrawingError().message
        && <button type="button" onClick={() => window.location.reload()}>{t('Reload the page')}</button>}
    </div>
  )
}

/**
 * Asks before leaving with something unsaved. Going to another screen of the app first waits for a save on its way and
 * asks only if it did not succeed; closing the tab asks at once.
 */
function useLeaveWarning(unsaved: boolean, saver: DrawingSaver, blockUnsaved: () => boolean) {
  // Asked at the moment of leaving: the editor says what it holds in the page, not to React.
  const blocker = useBlocker(useCallback(() => unsaved || blockUnsaved(), [unsaved, blockUnsaved]))
  /** The move being held now: a second Back while the question is up holds it anew, and one answer serves it. */
  const held = useRef(blocker)
  const asking = useRef(false)
  useEffect(() => {
    held.current = blocker
    if (blocker.state !== 'blocked' || asking.current) return
    asking.current = true
    void (async () => {
      if (saver.snapshot().status === 'saving') await saver.save()
      const leave = (saver.snapshot().status === 'saved' && !blockUnsaved()) || await askConfirm({
        message: blockUnsaved() ? t('The block being edited is not saved. Leave anyway?') : t('The drawing is not saved. Leave anyway?'),
        action: t('Leave the drawing'), danger: true, stays: true })
      asking.current = false
      if (held.current.state !== 'blocked') return
      if (leave) held.current.proceed()
      else held.current.reset()
    })()
  }, [blocker, saver, blockUnsaved])
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (unsaved || blockUnsaved()) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved, blockUnsaved])
}
