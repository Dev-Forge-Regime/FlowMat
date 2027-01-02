import { QueryClient, type MutationOptions } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useShipmentMutations } from './useSalesShipments'

const mock = vi.hoisted(() => ({ client: undefined as QueryClient | undefined, post: vi.fn() }))
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQueryClient: () => mock.client,
  useMutation: (options: MutationOptions<unknown, Error, unknown>) => ({
    mutateAsync: (input: unknown) => mock.client!.getMutationCache().build(mock.client!, options).execute(input),
  }),
}))
vi.mock('../../../shared/api/httpClient', () => ({ httpClient: { post: mock.post } }))

const stale = [
  ['sales-shipments', 'project', 'order'],
  ['shipping-options', 'order'],
  ['reservation-options', 'order'],
  ['sales-orders', 'project'],
]

describe('what a shipment reloads', () => {
  beforeEach(() => {
    mock.client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    mock.post.mockResolvedValue({ success: true, data: {}, message: null })
    for (const key of stale) mock.client.setQueryData(key, [])
  })
  afterEach(() => { mock.client?.clear(); vi.resetAllMocks() })

  for (const action of ['ship', 'cancel'] as const) {
    it(`${action} reloads what is left to ship and to hold`, async () => {
      const hook: ReturnType<typeof useShipmentMutations> = Reflect.apply(useShipmentMutations, undefined, ['project', 'order'])
      const mutate = hook[action].mutateAsync as (input: unknown) => Promise<unknown>
      await mutate({ shipmentId: 'shipment', reason: 'wrong' })
      for (const key of stale) expect(mock.client!.getQueryState(key)?.isInvalidated, key[0]).toBe(true)
    })
  }
})
