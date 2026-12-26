import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query'
import type { ApiEnvelope } from '../types/api'
import { httpClient } from './httpClient'
import { unwrapApiResponse } from './unwrapApiResponse'

/** One page of a list, newest first; nextCursor is null at the end (docs/architecture/adr/ADR-103-list-paging.md). */
export interface ListPage<T> {
  items: T[]
  nextCursor: string | null
}

/** What a list is of: a project by its id, or something else by its name, such as a workflow. */
type Scope = string | Record<string, string>
const scoped = (scope: Scope) => typeof scope === 'string' ? { projectId: scope } : scope

async function readPage<P>(path: string, scope: Scope, filter: Record<string, string>, limit: number, cursor: string | null): Promise<P> {
  const params = new URLSearchParams({ ...scoped(scope), ...filter, limit: String(limit) })
  if (cursor) params.set('cursor', cursor)
  return unwrapApiResponse(await httpClient.get<ApiEnvelope<P>>(`${path}/search?${params.toString()}`))
}

/** Everything a search finds, for a file of all of it: read only when asked for, in the largest pages. */
export async function readEveryPage<T>(path: string, projectId: string, filter: Record<string, string>): Promise<T[]> {
  const found: T[] = []
  let cursor: string | null = null
  do {
    const page: ListPage<T> = await readPage<ListPage<T>>(path, projectId, filter, 500, cursor)
    found.push(...page.items)
    cursor = page.nextCursor
  } while (cursor)
  return found
}

/** A list a page at a time from its search address: what is loaded is not all there is while there is a next page. */
export function usePagedList<T, P extends ListPage<T> = ListPage<T>>(
  queryKey: QueryKey, path: string, scope: Scope, filter: Record<string, string>, pageSize = 100,
) {
  return useInfiniteQuery({
    queryKey: [...queryKey, 'pages', filter, pageSize],
    queryFn: ({ pageParam }) => readPage<P>(path, scope, filter, pageSize, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: Object.values(scoped(scope)).every(Boolean),
  })
}
