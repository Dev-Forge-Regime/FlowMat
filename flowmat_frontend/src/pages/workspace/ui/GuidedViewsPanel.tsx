import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useGuidedViewMutations, type GuidedViewInput } from '../../../entities/workflow/api/useGuidedViews'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { BEAT_MS, liveFocus, neighbourChapter, nextBeat, type GuidedChapter } from '../model/guidedViews'
import { t } from '../../../shared/i18n/t'

const MAX_CHAPTERS = 8
const MAX_PROCESSES = 30

/**
 * archify's guided views (adapted from archify viewer/guided-views.js, Apache-2.0): the workflow told in chapters. Each
 * chapter shows some processes strongly and the rest receded; choosing one brings it into view, and playing walks each
 * chapter's processes in order, one beat each, then goes on to the next chapter. The address keeps the chapter and the
 * process reached (`#view=`, `&beat=`), so a copied link opens the same moment. Whoever may edit the workflow makes a
 * chapter from the processes selected on the canvas, renames it, moves it and deletes it (ADR-037).
 */
export function GuidedViewsPanel({
  workflowId, chapters, activeId, beat, known, nameOf, canEdit, selectedProcessIds, onShow, onClear, onClose,
}: {
  workflowId: string
  chapters: readonly GuidedChapter[]
  activeId: string | null
  beat: string | null
  known(processId: string): boolean
  nameOf(processId: string): string
  canEdit: boolean
  /** The processes selected on the canvas, in reading order, for a new chapter. */
  selectedProcessIds: readonly string[]
  onShow(viewId: string, beat?: string | null): void
  onClear(): void
  onClose(): void
}) {
  const queryClient = useQueryClient()
  const { create, update, remove, reorder } = useGuidedViewMutations(workflowId)
  const [playing, setPlaying] = useState(false)
  const [form, setForm] = useState<{ mode: 'new' | 'edit'; label: string; note: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null)
  const busy = create.isPending || update.isPending || remove.isPending || reorder.isPending
  const active = chapters.find((chapter) => chapter.id === activeId) ?? null
  const activeIndex = active ? chapters.indexOf(active) : -1
  const showRef = useRef(onShow)
  showRef.current = onShow

  // Playing: one beat at a time, on to the next chapter after the last process, and stop after the last chapter.
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      const start = activeId ?? chapters.find((chapter) => liveFocus(chapter, known).length > 0)?.id
      const next = start ? nextBeat(chapters, { viewId: start, beat: activeId ? beat : null }, known) : null
      if (next) showRef.current(next.viewId, next.beat)
      else setPlaying(false)
    }, activeId ? BEAT_MS : 0)
    return () => window.clearTimeout(timer)
  }, [activeId, beat, chapters, known, playing])

  // A form or a delete question belongs to the chapter it was opened for.
  useEffect(() => {
    setForm((current) => (current?.mode === 'edit' ? null : current))
    setConfirmDelete(false)
  }, [activeId])

  async function run(action: () => Promise<unknown>, done: string) {
    setMessage(null)
    try {
      await action()
      setMessage({ error: false, text: done })
      return true
    } catch (error) {
      if (errorStatus(error) === 409) {
        void queryClient.invalidateQueries({ queryKey: ['guided-views', workflowId] })
        setMessage({ error: true, text: t('Someone changed this chapter meanwhile. It has been reloaded; make the change again.') })
      } else {
        setMessage({ error: true, text: errorMessage(error, t('The chapter could not be saved.')) })
      }
      return false
    }
  }

  async function submit() {
    if (!form) return
    const input: GuidedViewInput = {
      label: form.label.trim(),
      note: form.note.trim() || null,
      focusProcessIds: form.mode === 'new' || !active ? [...selectedProcessIds] : [...active.focus],
    }
    const saved = form.mode === 'new'
      ? await run(async () => {
        const made = await create.mutateAsync(input)
        onShow(made.guidedViewId)
      }, t('Added chapter {label}', { label: input.label }))
      : active && await run(() => update.mutateAsync({ ...input, guidedViewId: active.id, version: active.version }),
        t('Saved chapter {label}', { label: input.label }))
    if (saved) setForm(null)
  }

  const tooManySelected = selectedProcessIds.length > MAX_PROCESSES

  return (
    <section className="process-index guided-views" role="region" aria-label={t('Guided views')}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !form) {
          event.preventDefault()
          event.stopPropagation()
          setPlaying(false)
          onClose()
        }
      }}>
      <header className="process-index-head">
        <strong>{t('Guided views')}</strong>
        <small>{chapters.length === 1 ? t('1 chapter') : t('{count} chapters', { count: chapters.length })}</small>
        <button type="button" className="process-index-close" aria-label={t('Close guided views')} title={t('Close (Esc)')}
          onClick={() => {
            setPlaying(false)
            onClose()
          }}>&#215;</button>
      </header>
      <div className="process-index-list">
        {chapters.length === 0 && (
          <p className="process-index-empty">
            {t('No chapters yet.')}{canEdit ? ` ${t('Select processes on the canvas and add one to walk a reader through the workflow.')}` : ''}
          </p>
        )}
        <ol className="guided-views-chapters" aria-label={t('Chapters')}>
          {chapters.map((chapter, index) => {
            const shown = liveFocus(chapter, known).length
            return (
              <li key={chapter.id}>
                <button type="button" className="process-index-item guided-views-chapter"
                  aria-current={chapter.id === activeId ? 'true' : undefined}
                  onClick={() => {
                    setPlaying(false)
                    onShow(chapter.id)
                  }}>
                  <span className="guided-views-number" aria-hidden="true">{index + 1}</span>
                  <strong>{chapter.label}</strong>
                  <small>{shown === 0 ? t('no processes left') : shown === 1 ? t('1 process') : t('{count} processes', { count: shown })}</small>
                </button>
              </li>
            )
          })}
        </ol>
        {active && (
          <div className="guided-views-caption" aria-label={t('Chapter being read')}>
            <strong>{activeIndex + 1} / {chapters.length} · {active.label}</strong>
            {active.note && <p>{active.note}</p>}
            {beat && <p className="guided-views-beat">{t('At {name}', { name: nameOf(beat) })}</p>}
          </div>
        )}
        <div className="guided-views-controls">
          <button type="button" disabled={!active || activeIndex <= 0} onClick={() => {
            const previous = active && neighbourChapter(chapters, active.id, -1)
            if (previous) onShow(previous.id)
          }}>{t('Previous')}</button>
          <button type="button" aria-pressed={playing} disabled={chapters.every((chapter) => liveFocus(chapter, known).length === 0)}
            onClick={() => setPlaying((on) => !on)}>{playing ? t('Pause') : t('Play')}</button>
          <button type="button" disabled={!active || activeIndex >= chapters.length - 1} onClick={() => {
            const following = active && neighbourChapter(chapters, active.id, 1)
            if (following) onShow(following.id)
          }}>{t('Next')}</button>
          {active && (
            <button type="button" onClick={() => {
              void navigator.clipboard?.writeText(window.location.href).then(
                () => setMessage({ error: false, text: t('Copied a link to this moment') }),
                () => setMessage({ error: true, text: t('The link could not be copied') }))
            }}>{t('Copy link')}</button>
          )}
        </div>
        {canEdit && !form && (
          <div className="guided-views-controls">
            <button type="button" disabled={busy || selectedProcessIds.length === 0 || tooManySelected || chapters.length >= MAX_CHAPTERS}
              title={chapters.length >= MAX_CHAPTERS ? t('A workflow takes at most {MAX_CHAPTERS} chapters', { MAX_CHAPTERS })
                : selectedProcessIds.length === 0 ? t('Select the processes for the chapter on the canvas first')
                  : tooManySelected ? t('A chapter shows at most {MAX_PROCESSES} processes', { MAX_PROCESSES }) : undefined}
              onClick={() => setForm({ mode: 'new', label: t('Chapter {number}', { number: chapters.length + 1 }), note: '' })}>
              {selectedProcessIds.length === 1 ? t('New chapter from 1 selected process')
                : t('New chapter from {count} selected processes', { count: selectedProcessIds.length })}
            </button>
            {active && (
              <>
                <button type="button" disabled={busy}
                  onClick={() => setForm({ mode: 'edit', label: active.label, note: active.note ?? '' })}>{t('Edit')}</button>
                <button type="button" disabled={busy || selectedProcessIds.length === 0 || tooManySelected}
                  title={t('Show the processes selected on the canvas instead')}
                  onClick={() => void run(() => update.mutateAsync({ guidedViewId: active.id, version: active.version,
                    label: active.label, note: active.note, focusProcessIds: [...selectedProcessIds] }),
                  t(selectedProcessIds.length === 1 ? 'Chapter {label} now shows 1 process' : 'Chapter {label} now shows {count} processes', { label: active.label, count: selectedProcessIds.length }))}>
                  {t('Use selection')}
                </button>
                <button type="button" aria-label={t('Move chapter up')} disabled={busy || activeIndex <= 0}
                  onClick={() => {
                    const ids = chapters.map((chapter) => chapter.id)
                    ;[ids[activeIndex - 1], ids[activeIndex]] = [ids[activeIndex], ids[activeIndex - 1]]
                    void run(() => reorder.mutateAsync(ids), t('Moved {label} up', { label: active.label }))
                  }}>&#8593;</button>
                <button type="button" aria-label={t('Move chapter down')} disabled={busy || activeIndex >= chapters.length - 1}
                  onClick={() => {
                    const ids = chapters.map((chapter) => chapter.id)
                    ;[ids[activeIndex + 1], ids[activeIndex]] = [ids[activeIndex], ids[activeIndex + 1]]
                    void run(() => reorder.mutateAsync(ids), t('Moved {label} down', { label: active.label }))
                  }}>&#8595;</button>
                {confirmDelete ? (
                  <>
                    <button type="button" disabled={busy} onClick={() => {
                      const label = active.label
                      void run(() => remove.mutateAsync(active.id), t('Deleted chapter {label}', { label })).then((done) => {
                        if (done) onClear()
                      })
                    }}>{t('Delete {label}', { label: active.label })}</button>
                    <button type="button" onClick={() => setConfirmDelete(false)}>{t('Keep')}</button>
                  </>
                ) : (
                  <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)}>{t('Delete')}</button>
                )}
              </>
            )}
          </div>
        )}
        {form && (
          <form className="guided-views-form" aria-label={form.mode === 'new' ? t('New chapter') : t('Edit chapter')}
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}>
            <label>
              <span>{t('Name')}</span>
              <input value={form.label} maxLength={48} required autoFocus
                onChange={(event) => setForm({ ...form, label: event.target.value })} />
            </label>
            <label>
              <span>{t('Note')}</span>
              <textarea value={form.note} maxLength={140} rows={2}
                onChange={(event) => setForm({ ...form, note: event.target.value })} />
            </label>
            {form.mode === 'new' && (
              <small>{t('Shows {names}, in that order.', { names: selectedProcessIds.map(nameOf).join(', ') })}</small>
            )}
            <div className="guided-views-controls">
              <button type="submit" disabled={busy || !form.label.trim()}>{form.mode === 'new' ? t('Add chapter') : t('Save')}</button>
              <button type="button" disabled={busy} onClick={() => setForm(null)}>{t('Cancel')}</button>
            </div>
          </form>
        )}
        {message && (
          <p role={message.error ? 'alert' : 'status'} className="guided-views-message" data-error={message.error || undefined}>
            {message.text}
          </p>
        )}
      </div>
    </section>
  )
}
