import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useRolesQuery } from '../../../entities/admin/api/useRolesQuery'
import { useAdminUsersQuery } from '../../../entities/admin/api/useAdminUsersQuery'
import { useUserRolesQuery } from '../../../entities/admin/api/useUserRolesQuery'
import { useGrantRoleMutation } from '../../../entities/admin/api/useGrantRoleMutation'
import { useRevokeRoleMutation } from '../../../entities/admin/api/useRevokeRoleMutation'
import type { RoleDto, UserDto, UserRoleDto } from '../../../shared/types/api'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

function Badge({ name, color }: { name: string; color: string }) {
  return (
    <span className="ui-badge" style={{ background: `${color}22`, color }}>
      {name}
    </span>
  )
}

const roleColor = (name: string) => name === 'admin' ? '#8b5cf6' : '#64748b'

function RolesPanel({ roles }: { roles: RoleDto[] }) {
  return (
    <div className="ui-card">
      <h2 className="ui-flush">{t('System Roles')}</h2>
      <table aria-label={t('System Roles')} data-width="full" data-size="body" data-density="roomy">
        <thead><tr><th>{t('Name')}</th><th>{t('Description')}</th></tr></thead>
        <tbody>
          {roles.map((r) => (
            <tr key={r.roleId}>
              <td><Badge name={r.roleName} color={roleColor(r.roleName)} /></td>
              <td>{r.roleDescription ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function UserRoleDrawer({ user, roles }: { user: UserDto; roles: RoleDto[] }) {
  const { data: userRoles = [], isLoading, isError, error } = useUserRolesQuery(user.userId)
  const grantMutation = useGrantRoleMutation(user.userId)
  const revokeMutation = useRevokeRoleMutation(user.userId)
  const [actionError, setActionError] = useState<string | null>(null)

  const grantedNames = new Set(userRoles.map((ur) => ur.roleName))
  const grantable = roles.filter((r) => !grantedNames.has(r.roleName))

  async function handleGrant(roleName: string) {
    setActionError(null)
    try { await grantMutation.mutateAsync(roleName) }
    catch (err) { setActionError(err instanceof Error ? err.message : t('Failed to grant role.')) }
  }

  async function handleRevoke(ur: UserRoleDto) {
    if (!await askConfirm({ message: t('Revoke "{roleName}" from {userId}?', { roleName: ur.roleName, userId: user.userId }), action: t('Revoke role') })) return
    setActionError(null)
    try { await revokeMutation.mutateAsync(ur.userRolesId) }
    catch (err) { setActionError(err instanceof Error ? err.message : t('Failed to revoke role.')) }
  }

  return (
    <div className="ui-drawer">
      {actionError && <p className="ui-danger ui-small ui-flush">{actionError}</p>}
      {isLoading && <span className="ui-faint ui-small">{t('Loading…')}</span>}
      {isError && <span className="ui-danger ui-small">{error instanceof Error ? error.message : t('Error')}</span>}

      {!isLoading && !isError && (
        <div className="ui-wrap-row">
          {userRoles.length === 0 && <span className="ui-small ui-faint">{t('No roles')}</span>}
          {userRoles.map((ur) => (
            <span key={ur.userRolesId} className="ui-chip-group">
              <Badge name={ur.roleName} color={roleColor(ur.roleName)} />
              <button
                type="button"
                onClick={() => void handleRevoke(ur)}
                disabled={revokeMutation.isPending}
                data-chip="revoke"
              >
                ✕
              </button>
            </span>
          ))}
          {grantable.map((r) => (
            <button
              key={r.roleId}
              type="button"
              onClick={() => void handleGrant(r.roleName)}
              disabled={grantMutation.isPending}
              data-chip="grant"
            >
              + {r.roleName}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function UsersPanel({ roles }: { roles: RoleDto[] }) {
  const [search, setSearch] = useState('')
  const [submitted, setSubmitted] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const { data: users = [], isLoading, isError, error } = useAdminUsersQuery(submitted)

  function handleSearch(e: FormEvent) {
    e.preventDefault()
    setSubmitted(search.trim())
    setExpandedId(null)
  }

  return (
    <div className="ui-card">
      <h2 className="ui-flush">{t('User Role Management')}</h2>
      <form onSubmit={handleSearch} className="ui-flex-row">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('Search by user ID, name, or email')}
        />
        <button type="submit" data-chip="search">
          {t('Search')}
        </button>
      </form>

      {isLoading && <p className="ui-faint">{t('Searching…')}</p>}
      {isError && <p className="ui-danger ui-small">{error instanceof Error ? error.message : t('Search failed.')}</p>}
      {!isLoading && !isError && submitted && users.length === 0 && (
        <p className="ui-faint">{t('No users found.')}</p>
      )}

      {users.length > 0 && (
        <table aria-label={t('User Role Management')} data-width="full" data-size="body" data-density="roomy">
          <thead>
            <tr>
              <th>{t('User ID')}</th>
              <th>{t('Name')}</th>
              <th>{t('Email')}</th>
              <th>{t('Status')}</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <>
                <tr
                  key={u.userId}
                  onClick={() => setExpandedId(expandedId === u.userId ? null : u.userId)}
                  className={expandedId === u.userId ? 'ui-click ui-row--active' : 'ui-click'}
                >
                  <td><code className="ui-small">{u.userId}</code></td>
                  <td>{u.userName}</td>
                  <td>{u.userEmail}</td>
                  <td>{nameOf('userStatus', u.userStatus)}</td>
                </tr>
                {expandedId === u.userId && (
                  <tr key={`${u.userId}-roles`}>
                    <td colSpan={4} className="ui-td--drawer">
                      <UserRoleDrawer user={u} roles={roles} />
                    </td>
                  </tr>
                )}
              </>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function AdminRoute() {
  const { data: roles = [], isLoading: rolesLoading, isError: rolesError, error: rolesErr } = useRolesQuery()

  return (
    <div className="app-page ui-page--screen ui-page--narrow">
      <header className="ui-head--page">
        <Link to="/" className="ui-back-link ui-back-link--plain">{t('← Home')}</Link>
        <h1 className="ui-flush">{t('Admin — Role Management')}</h1>
      </header>

      {rolesLoading && <p className="ui-faint">{t('Loading…')}</p>}
      {rolesError && (
        <p className="ui-danger">
          {rolesErr instanceof Error ? rolesErr.message : t('Failed to load. Check permissions.')}
        </p>
      )}

      {!rolesLoading && !rolesError && (
        <>
          <RolesPanel roles={roles} />
          <UsersPanel roles={roles} />
        </>
      )}
    </div>
  )
}
