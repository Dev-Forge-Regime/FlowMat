// The drawing of one workflow once it is loaded: the editor (or the viewer), its save state and what needs a decision.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useBlocker } from 'react-router-dom'
import { fitCamera, toSvgFragment, type EditorDocument, type LengthUnit } from '@dev-forge-regime/flowmat-editor'
import { DraftingEditor } from '@dev-forge-regime/flowmat-editor/react'
import type { ServerEditorDocument } from '../../../entities/editor-document/model/editorDocumentBackendAdapter'
import { currentLanguage } from '../../../shared/i18n/language'
import { t } from '../../../shared/i18n/t'
import { StatusMark } from '../../../shared/ui/StatusBadge'
import { blocksTooLarge } from '../model/drawingMerge'
import { DrawingSaver, type DrawingApi, type DrawingState, type SaveStatus } from '../model/drawingSaver'
import { drawingKorean } from '../model/drawingKorean'
import { downloadDxf, readDxf } from '../model/drawingFiles'
import { DrawingViewer } from './DrawingViewer'
import './drawing.css'

interface Props {
  api: DrawingApi
  loaded: ServerEditorDocument
  title: string
  /** Back to the workflow's canvas. */
  back: string
  canEdit: boolean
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
      <div className="drawing-stage" ref={stage}>
        {size && <Drawing {...props} size={size} />}
      </div>
    </div>
  )
}

/** A new drawing is in millimetres, as a floor plan is; this is stored with the first thing drawn. */
function newDrawingUnits(document: ServerEditorDocument): EditorDocument {
  return document.elements.length === 0 && !document.units ? { ...document, units: 'mm' } : document
}

/** All of the drawing, or for an empty one the top left at full size. */
function openingCamera(document: ServerEditorDocument, width: number, height: number) {
  const { bounds } = toSvgFragment(document.elements, { layers: document.layers, blocks: document.blocks })
  return bounds ? fitCamera(bounds, width, height) : { x: 0, y: 0, zoom: 1 }
}

function Drawing({ api, loaded, title, back, canEdit, size }: Props & { size: { width: number; height: number } }) {
  const [saver] = useState(() => new DrawingSaver(api, loaded, newDrawingUnits(loaded)))
  const editorRef = useRef<HTMLDivElement>(null)
  const state = useSyncExternalStore(saver.subscribe, saver.snapshot)
  const [notice, setNotice] = useState<string | null>(null)
  const unsaved = canEdit && state.status !== 'saved'
  const korean = currentLanguage() === 'ko' ? drawingKorean : undefined

  useLeaveWarning(unsaved)

  // Open with the whole drawing in view, in the room the drawing area really has under the tools.
  useLayoutEffect(() => {
    const area = editorRef.current?.querySelector('.flowmat-drafting-canvas')?.getBoundingClientRect()
    if (area && area.width > 0 && area.height > 0) saver.look(openingCamera(loaded, area.width, area.height))
  }, [saver, loaded])

  const edit = useCallback((document: EditorDocument) => { void saver.edit(document) }, [saver])

  const exportDxf = useCallback(() => {
    const notes = downloadDxf(saver.snapshot().document, title)
    setNotice(notes.length === 0 ? null
      : `${t('Exported to DXF with changes')}: ${notes.join(' ')}`)
  }, [saver, title])

  /**
   * A DXF file replaces the whole drawing. The editor's own button does that without asking, so it is hidden
   * (drawing.css) and the file is read here: it is checked and asked about before anything on screen changes.
   */
  async function openDxf(file: File) {
    try {
      const { document: read, skipped } = await readDxf(file)
      if (blocksTooLarge(read)) {
        setNotice(t('This file was not opened: its blocks are larger than the 2 MiB a drawing can hold.'))
        return
      }
      if (saver.snapshot().document.elements.length > 0
        && !window.confirm(t('Opening a DXF file replaces the whole drawing. Continue?'))) return
      const area = editorRef.current?.querySelector('.flowmat-drafting-canvas')?.getBoundingClientRect()
      const { bounds } = toSvgFragment(read.elements, { layers: read.layers, blocks: read.blocks })
      edit({ ...read, camera: bounds && area ? fitCamera(bounds, area.width, area.height) : read.camera })
      setNotice(skipped ? `${t('Not read from the file')}: ${skipped}` : null)
    } catch (error) {
      setNotice(`${t('Could not open the file')}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return (
    <>
      <header className="drawing-head">
        <Link to={back} className="drawing-head__back"><span aria-hidden="true">← </span>{t('Workflow')}</Link>
        <h1>{t('Drawing')} · {title}</h1>
        {canEdit
          ? <SaveState status={state.status} />
          : <span className="drawing-head__note">{t('You can view, print and export this drawing.')}</span>}
        {canEdit && (
          <div role="group" aria-label={t('Drawing settings')} className="drawing-head__settings">
            <label>
              {t('Units')}{' '}
              <select value={state.document.units ?? ''} onChange={(event) =>
                edit(withSetting(saver.snapshot().document, 'units', (event.target.value || undefined) as LengthUnit | undefined))}>
                <option value="">—</option>
                {UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
              </select>
            </label>
            <ScaleField value={state.document.drawingScale}
              onChange={(scale) => edit(withSetting(saver.snapshot().document, 'drawingScale', scale))} />
            <label className="drawing-file">
              {t('Open DXF')}
              <input type="file" accept=".dxf" onChange={(event) => {
                const file = event.target.files?.[0]
                // Cleared, so that the same file can be opened again.
                event.target.value = ''
                if (file) void openDxf(file)
              }} />
            </label>
            <button type="button" onClick={exportDxf}>{t('Export DXF')}</button>
          </div>
        )}
      </header>
      {canEdit && <Attention state={state} saver={saver} onExportDxf={exportDxf} />}
      {notice && <p className="drawing-notice" role="status">{notice}</p>}
      {canEdit ? (
        <div ref={editorRef} className="drawing-editor">
          <DraftingEditor document={state.document} onChange={edit} width={size.width} height={size.height}
            labels={korean?.labels} prompt={korean?.prompt} layerLabels={korean?.layerLabels}
            blockLabels={korean?.blockLabels} symbolNames={korean?.symbolNames} />
        </div>
      ) : (
        <div ref={editorRef} className="drawing-editor">
          <DrawingViewer document={state.document} width={size.width} height={size.height} title={title}
            onExportDxf={exportDxf} />
        </div>
      )}
    </>
  )
}

function withSetting<K extends 'units' | 'drawingScale'>(document: EditorDocument, key: K, value: EditorDocument[K]) {
  const next = { ...document, [key]: value }
  if (value === undefined) delete next[key]
  return next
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

/** What happened to a save and what can be done about it; the drawing on screen stays meanwhile. */
function Attention({ state, saver, onExportDxf }: { state: DrawingState; saver: DrawingSaver; onExportDxf: () => void }) {
  const [dismissed, setDismissed] = useState(0)
  if (state.status === 'conflict') {
    return (
      <div className="drawing-alert" role="alert">
        <p>
          {t('Someone else changed the same part of this drawing. Your drawing is still on screen and is not saved.')}
          {' '}({state.conflicts.join(', ')}){state.failure ? ` ${state.failure}` : ''}
        </p>
        <button type="button" onClick={() => {
          if (window.confirm(t('Save your drawing over theirs? Their changes are lost.'))) void saver.overwrite()
        }}>{t('Save mine over theirs')}</button>
        <button type="button" onClick={() => {
          if (window.confirm(t('Show their drawing? Your unsaved changes are lost.'))) void saver.reload()
        }}>{t('Discard mine and show theirs')}</button>
        <button type="button" onClick={onExportDxf}>{t('Export DXF')}</button>
      </div>
    )
  }
  if (state.status === 'failed') {
    const tooLarge = state.failure === 'blocks-too-large'
    return (
      <div className="drawing-alert" role="alert">
        <p>
          {tooLarge
            ? t('The blocks of this drawing are larger than 2 MiB, so it cannot be saved. Undo, or remove some blocks.')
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
        <button type="button" onClick={() => setDismissed(state.merged)}>{t('OK')}</button>
      </div>
    )
  }
  return null
}

/** Asks before leaving with something unsaved: another screen of the app, or closing the tab. */
function useLeaveWarning(unsaved: boolean) {
  const blocker = useBlocker(unsaved)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    if (window.confirm(t('The drawing is not saved. Leave anyway?'))) blocker.proceed()
    else blocker.reset()
  }, [blocker])
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])
}
