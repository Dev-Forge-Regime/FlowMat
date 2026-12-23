import { useState, type FormEvent } from 'react'
import { useCopyBomMutation } from '../../../entities/bom/api/useBoms'
import { errorMessage } from '../../../shared/lib/errorMessage'
import type { BomDto, ItemDto } from '../../../shared/types/api'
import { t } from '../../../shared/i18n/t'

/**
 * Starts another product's BOM from this one: same base and materials, as that product's first draft
 * (docs/domain/inventory-bom-lot-contract.md §5 "BOM 복사"). Only products without a BOM are offered.
 */
export function BomCopyForm({
  projectId,
  bom,
  items,
  productsWithBom,
  onCopied,
}: {
  projectId: string
  bom: BomDto
  items: ItemDto[]
  productsWithBom: Set<string>
  onCopied: (bomId: string) => void
}) {
  const copyMutation = useCopyBomMutation(projectId)
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const [name, setName] = useState('')
  const materials = new Set(bom.lines.map((line) => line.childItemId))
  const choices = items.filter((item) => !productsWithBom.has(item.itemId) && !materials.has(item.itemId) && item.itemId !== bom.targetItemId)

  async function submit(e: FormEvent) {
    e.preventDefault()
    try {
      const copy = await copyMutation.mutateAsync({ bomId: bom.bomId, targetItemId: target, bomName: name.trim() || undefined })
      setOpen(false)
      onCopied(copy.bomId)
    } catch {
      // Shown below.
    }
  }

  if (!open) {
    return (
      <button type="button" data-act="end" onClick={() => setOpen(true)} disabled={choices.length === 0}>
        {t('Copy to another product')}
      </button>
    )
  }
  return (
    <form aria-label={t('Copy BOM')} onSubmit={(e) => void submit(e)} className="ui-stack--snug ui-caption">
      <select value={target} onChange={(e) => setTarget(e.target.value)} required aria-label={t('Copy to product')}>
        <option value="" disabled>
          {t('Product without a BOM')}
        </option>
        {choices.map((item) => (
          <option key={item.itemId} value={item.itemId}>
            {item.itemCode} · {item.itemName}
          </option>
        ))}
      </select>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('name (default: {bomName})', { bomName: bom.bomName })} aria-label={t('New BOM name')} />
      <div className="ui-tools">
        <button type="submit" disabled={!target || copyMutation.isPending}>
          {t('Copy as draft')}
        </button>
        <button type="button" data-tone="ghost" onClick={() => setOpen(false)}>
          {t('Cancel')}
        </button>
      </div>
      {copyMutation.isError && <p className="ui-danger ui-flush">{errorMessage(copyMutation.error, 'The BOM could not be copied.')}</p>}
    </form>
  )
}
