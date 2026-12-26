import { usePagedList } from '../../../shared/api/pagedList'
import type { ProductionRunDto } from '../../../shared/types/api'

/** A workflow's runs a page at a time, newest first; `q` is looked for in the run's and its work order's number (ADR-103). */
export function useProductionRunPages(workflowId: string, q = '') {
  return usePagedList<ProductionRunDto>(['production-runs', workflowId], '/production-runs', { workflowId }, { ...(q && { q }) })
}
