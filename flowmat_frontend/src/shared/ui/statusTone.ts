export type StatusKind = 'item' | 'inventory' | 'lot' | 'bom' | 'equipment' | 'run' | 'workOrder' | 'purchaseOrder'
export type StatusTone = 'good' | 'doing' | 'warn' | 'bad' | 'off'

const TONES: Record<string, StatusTone> = {
  active: 'good',
  available: 'good',
  approved: 'good',
  finished: 'good',
  completed: 'good',
  running: 'doing',
  in_progress: 'doing',
  pending: 'warn',
  quote: 'warn',
  confirmed: 'doing',
  ordered: 'doing',
  received: 'good',
  failed: 'bad',
  cancelled: 'off',
  reserved: 'warn',
  hold: 'warn',
  draft: 'warn',
  pending_approval: 'warn',
  inspection_pending: 'warn',
  maintenance: 'warn',
  quarantined: 'bad',
  expired: 'bad',
  inactive: 'off',
  discontinued: 'off',
  retired: 'off',
  consumed: 'off',
  closed: 'off',
}

/** How a status reads: fine, under way, waiting, stopped or out of use. A code this list does not know reads as out of use. */
export function statusTone(status: string): StatusTone {
  return TONES[status] ?? 'off'
}
