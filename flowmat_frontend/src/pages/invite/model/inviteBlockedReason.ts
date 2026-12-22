import type { ProjectInvitePreviewDto } from '../../../shared/types/api'
import { nameOf, t } from '../../../shared/i18n/t'

/**
 * Why the current user cannot accept this invite, or null when they can.
 * Mirrors the checks ProjectInviteServiceImpl.acceptInvite enforces server-side.
 */
export function inviteBlockedReason(preview: ProjectInvitePreviewDto | undefined): string | null {
  if (!preview) return null
  if (preview.inviteStatus !== 'pending') return t('This invitation is already {status}.', { status: nameOf('inviteStatus', preview.inviteStatus) })
  if (preview.expired) return t('This invitation has expired. Ask the project owner to send a new one.')
  if (!preview.addressedToCurrentUser) {
    return t('This invitation was sent to {address}. Sign in with that account to accept it.', { address: preview.invitedEmailMasked ?? t('another address') })
  }
  return null
}
