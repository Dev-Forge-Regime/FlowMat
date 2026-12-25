import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query'
import type { ApiEnvelope } from '../types/api'
import { httpClient } from './httpClient'
import { unwrapApiResponse } from './unwrapApiResponse'

/** One page of a list, newest first; nextCursor is null at the end (docs/architecture/adr/ADR-103-list-paging.md). */
export interface ListPage<T> {
  items: T[]
  nextCursor: string | null
}

/** A list a page at a time from its search address: what is loaded is not all there is while there is a next page. */
export function usePagedList<T>(queryKey: QueryKey, path: string, projectId: string, filter: Record<string, string>, pageSize = 100) {
  return useInfiniteQuery({
    queryKey: [...queryKey, 'pages', filter, pageSize],
    queryFn: async ({ pageParam }): Promise<ListPage<T>> => {
      const params = new URLSearchParams({ projectId, ...filter, limit: String(pageSize) })
      if (pageParam) params.set('cursor', pageParam)
      return unwrapApiResponse(await httpClient.get<ApiEnvelope<ListPage<T>>>(`${path}/search?${params.toString()}`))
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: Boolean(projectId),
  })
}
