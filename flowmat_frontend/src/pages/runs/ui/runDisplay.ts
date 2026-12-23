export { formatQty } from '../../../shared/lib/formatQty'

export function isRunOpen(status: string): boolean {
  const normalized = status.toLowerCase()
  return normalized === 'running' || normalized === 'pending'
}
