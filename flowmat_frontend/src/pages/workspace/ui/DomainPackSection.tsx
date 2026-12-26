import { useState } from 'react'
import { useAddPackNode, useDomainPacks } from '../../../entities/workflow/api/domainPacks'
import { t } from '../../../shared/i18n/t'
import { errorMessage } from '../../../shared/lib/errorMessage'

/**
 * Nodes from the server's domain packs (ADR-083). A click adds the node with its ports, policy and executor, from the
 * newest version shown (ADR-085). New nodes are placed in rows so that they do not land on each other.
 */
export function DomainPackSection({ workflowId, canEdit, nodeCount }: {
  workflowId: string; canEdit: boolean; nodeCount: number
}) {
  const packs = useDomainPacks()
  const add = useAddPackNode()
  const [problem, setProblem] = useState<string | null>(null)

  async function addNode(packId: string, packVersion: string, nodeTypeId: string) {
    setProblem(null)
    try {
      await add.mutateAsync({ workflowId, packId, packVersion, nodeTypeId,
        posX: 80 + (nodeCount % 5) * 260, posY: 120 + Math.floor(nodeCount / 5) * 200 })
    } catch (error) {
      setProblem(errorMessage(error, t('Could not add the node.')))
    }
  }

  if (packs.isError || (packs.data && packs.data.length === 0)) return null
  return (
    <section aria-label={t('Domain packs')} className="max-h-1/2 flex-shrink-0 overflow-y-auto border-t border-[var(--border)] px-2 py-2 text-xs">
      {/* Folded: the kinds of node above are what most flows are drawn with, and they need the room. */}
      <details>
      <summary className="mb-1 cursor-pointer font-semibold text-[var(--text-h)]">{t('Domain packs')}</summary>
      {packs.isPending && <p>{t('Loading packs...')}</p>}
      {(packs.data ?? []).map((pack) => (
        <div key={pack.packId} role="group" aria-label={pack.title} className="mb-2">
          <div title={pack.description ?? undefined}>{t(pack.title)} <span className="opacity-60">{pack.version}</span></div>
          <div className="mt-1 flex flex-col gap-0.5">
            {pack.nodeTypes.map((type) => (
              <button key={type.nodeTypeId} type="button" disabled={!canEdit || add.isPending}
                title={type.description ? t(type.description) : undefined}
                onClick={() => void addNode(pack.packId, pack.version, type.nodeTypeId)}
                className="rounded border border-[var(--border)] px-1.5 py-1 text-left hover:border-[var(--accent)] disabled:opacity-50">
                {t('Add {name}', { name: t(type.title) })}{type.executorId ? '' : ` (${t('by hand')})`}
              </button>
            ))}
          </div>
        </div>
      ))}
      {problem && <p role="alert">{problem}</p>}
      </details>
    </section>
  )
}
