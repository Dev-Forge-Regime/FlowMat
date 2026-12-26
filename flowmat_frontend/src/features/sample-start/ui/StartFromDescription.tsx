import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { t } from '../../../shared/i18n/t'
import { errorMessage, errorStatus } from '../../../shared/lib/errorMessage'
import { draftToSpec, fetchDraftAvailability, requestDraft, type ProcessDraft } from '../model/draft'
import { buildSample } from '../model/samples'

/**
 * A first process from what the person makes, in their own words (docs/architecture/adr/ADR-047-process-draft-from-a-description.md,
 * ROADMAP §5 7 ①): the server drafts and checks it, the person reads it, and only then is it built in a new project the
 * same way as a sample. Shown only where the server has drafting turned on; the samples stay the way in without it, so a
 * first-time user is never offered a button that can only fail.
 */
export function StartFromDescription({ ownerId }: { ownerId: string | undefined }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [description, setDescription] = useState('')
  const availability = useQuery({ queryKey: ['process-draft-availability'], queryFn: fetchDraftAvailability, staleTime: 5 * 60 * 1000 })
  const draft = useMutation({ mutationFn: requestDraft })
  const build = useMutation({
    mutationFn: ({ value, owner }: { value: ProcessDraft; owner: string }) => buildSample(draftToSpec(value), owner),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['projects'] }),
    onSuccess: ({ projectId, workflowId }) => navigate(`/projects/${projectId}/workflows/${workflowId}`),
  })
  const name = (code: string) => draft.data?.items.find((item) => item.code === code)
  const flows = (list: { item: string; quantity: number }[]) =>
    list.map((flow) => `${name(flow.item)?.name ?? flow.item} ${flow.quantity} ${name(flow.item)?.unit ?? ''}`.trim()).join(' + ')

  if (availability.data !== true) return null

  return (
    <section aria-label={t('Start from a description')} className="flex h-full min-w-0 flex-col rounded-2xl bg-[var(--hp-card)] p-5 sm:col-span-2">
      <p className="mb-1 text-[13px] font-semibold">{t('Start from a description')}</p>
      <p className="mb-3 text-[12.5px] text-[var(--hp-muted)]">
        {t('Write what you make and how, and a draft of the process and materials is made for you. Read it and press make to create it in a new project. What you write is sent to the AI service that drafts it.')}
      </p>
      <textarea aria-label={t('What you make')} value={description} maxLength={2000} rows={3}
        onChange={(event) => setDescription(event.target.value)} placeholder={t('e.g. We mix melon syrup into raw milk, fill 200 ml bottles and pack 24 to a box.')}
        className="w-full rounded-lg bg-[var(--hp-card-2)] px-3 py-2 text-[13px] text-[var(--hp-text)] ring-1 ring-[var(--hp-line)]" />
      <div className="mt-2 flex gap-2">
        <button type="button" disabled={!description.trim() || draft.isPending} onClick={() => draft.mutate(description.trim())}
          className="rounded-lg bg-[var(--accent-strong)] px-3.5 py-2 text-[13px] font-semibold text-white disabled:opacity-50">
          {draft.isPending ? t('Drafting…') : t('Make a draft')}
        </button>
      </div>
      {draft.isError && (
        <p role="alert" className="mt-2 text-[12.5px] text-[var(--hp-danger)]">
          {errorStatus(draft.error) === 503 ? t('Starting from a description is not turned on for this server. Try a sample.') : errorMessage(draft.error)}
        </p>
      )}
      {draft.data && (
        <div aria-label={t('Draft')} role="group" className="mt-3 text-[12.5px] text-[var(--hp-text)]">
          <p className="font-semibold text-[var(--hp-text)]">{draft.data.title}</p>
          <p className="mb-1 text-[var(--hp-muted)]">{draft.data.summary}</p>
          <ol className="list-decimal pl-5">
            {draft.data.steps.map((step) => (
              <li key={step.name}>{step.name}: {flows(step.inputs)} → {flows(step.outputs)}{step.minutes > 0 ? ` (${t('{count} min', { count: step.minutes })})` : ''}</li>
            ))}
          </ol>
          <button type="button" disabled={!ownerId || build.isPending} onClick={() => ownerId && build.mutate({ value: draft.data!, owner: ownerId })}
            className="mt-2 rounded-lg bg-[var(--hp-card-2)] px-3.5 py-2 text-[13px] text-[var(--hp-text)] ring-1 ring-[var(--hp-line)] hover:ring-[var(--accent)] disabled:opacity-50">
            {build.isPending ? t('Making…') : t('Make from this draft')}
          </button>
          {build.isError && <p role="alert" className="mt-2 text-[var(--hp-danger)]">{t('Making from the draft stopped: {error}', { error: errorMessage(build.error) })}</p>}
        </div>
      )}
    </section>
  )
}
