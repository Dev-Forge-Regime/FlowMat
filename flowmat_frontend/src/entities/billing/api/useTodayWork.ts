import { useQuery } from '@tanstack/react-query'
import { httpClient } from '../../../shared/api/httpClient'
import { unwrapApiResponse } from '../../../shared/api/unwrapApiResponse'
import type { ApiEnvelope } from '../../../shared/types/api'

export interface TodayWorkRowDto {
  id: string
  number: string
  partnerName: string | null
  /** The day it was due, or shipped. */
  date: string
  amount: number
}

/** `count` and `amount` are of everything, `rows` the oldest of them only. */
export interface TodayWorkGroupDto {
  count: number
  amount: number
  unpricedLines: number
  rows: TodayWorkRowDto[]
}

/** The documents a project has to act on today (docs/architecture/adr/ADR-111-today-work.md). */
export interface TodayWorkDto {
  today: string
  payUntil: string
  toShip: TodayWorkGroupDto
  toInvoice: TodayWorkGroupDto
  toCollect: TodayWorkGroupDto
  toPay: TodayWorkGroupDto
  lateDeliveries: TodayWorkGroupDto
  /** Customers who did not pay by the day they promised (ADR-113). */
  brokenPromises: number
}

/** Read again each time it is opened: what was done on another screen has left the list. */
export function useTodayWorkQuery(projectId: string) {
  return useQuery<TodayWorkDto>({
    queryKey: ['today-work', projectId],
    enabled: Boolean(projectId),
    staleTime: 0,
    queryFn: async () => unwrapApiResponse(await httpClient.get<ApiEnvelope<TodayWorkDto>>(
      `/today-work?projectId=${encodeURIComponent(projectId)}`)),
  })
}
