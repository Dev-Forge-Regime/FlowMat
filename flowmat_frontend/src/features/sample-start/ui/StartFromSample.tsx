import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { nameOf, t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { currentLanguage } from '../../../shared/i18n/language'
import { OWN_DATA_START_PATH } from '../model/ownData'
import { buildSample, localizeSample, SAMPLE_STEPS, SAMPLES, type SampleSpec, type SampleStep } from '../model/samples'

const stepText = (step: SampleStep) => nameOf('sampleStep', step)

/**
 * Starts a first-time user on a ready process (docs/status/ROADMAP-2026-11-23.md §6 first run): builds an industry sample
 * in a new project and opens it, so the Plan panel answers at once.
 */
export function StartFromSample({ ownerId }: { ownerId: string | undefined }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [step, setStep] = useState<SampleStep | null>(null)
  const build = useMutation({
    mutationFn: ({ spec, owner }: { spec: SampleSpec; owner: string }) => buildSample(localizeSample(spec, currentLanguage()), owner, setStep),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['projects'] }),
    onSuccess: ({ projectId, workflowId }) => navigate(`/projects/${projectId}/workflows/${workflowId}`),
  })
  const building = build.isPending ? build.variables?.spec : undefined

  return (
    <section aria-label={t('Start from a sample')}
      className="flex h-full min-w-0 flex-col rounded-2xl bg-[var(--hp-card)] p-5 sm:col-span-2">
      <p className="mb-1 text-[13px] font-semibold">{t('Start from a sample')}</p>
      <p className="mb-3 text-[12.5px] text-[var(--hp-muted)]">
        {t('Makes a process filled with items, stock, equipment and times in a new project and opens it. One material is short on purpose, so the Plan panel shows the shortage and what can be made now as soon as it opens.')}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {SAMPLES.map((spec) => (
          <button key={spec.key} type="button" disabled={!ownerId || build.isPending}
            onClick={() => ownerId && build.mutate({ spec, owner: ownerId })}
            className="rounded-lg bg-[var(--hp-card-2)] px-3.5 py-2.5 text-left text-[13px] text-[var(--hp-text)] ring-1 ring-[var(--hp-line)] transition hover:ring-[var(--accent)] disabled:opacity-50">
            <span className="block font-semibold">{t('Make the {title} sample', { title: t(spec.title) })}</span>
            <span className="block text-[12px] text-[var(--hp-muted)]">{t(spec.summary)}</span>
          </button>
        ))}
      </div>
      <a href={OWN_DATA_START_PATH}
        className="mt-3 inline-block self-start text-[12.5px] font-semibold text-[var(--accent)] hover:underline">
        {t('Start with your own data')}
      </a>
      {building && step && (
        <p role="status" className="mt-2 text-[12.5px] text-[var(--hp-muted)]">
          {t('Making the {title} sample: {step} ({at}/{of})',
            { title: t(building.title), step: stepText(step), at: SAMPLE_STEPS.indexOf(step) + 1, of: SAMPLE_STEPS.length })}
        </p>
      )}
      {build.isError && (
        <p role="alert" className="mt-2 text-[12.5px] text-[var(--hp-danger)]">
          {t('The sample stopped at {step}: {error}', { step: step ? stepText(step) : t('the start'), error: errorMessage(build.error) })}
        </p>
      )}
    </section>
  )
}
