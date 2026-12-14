import { Navigate, Outlet } from 'react-router-dom'
import { useMyPermissionsQuery } from '../../entities/auth/api/useMyPermissionsQuery'
import { t } from '../../shared/i18n/t'

export function AdminGuard() {
  const { data, isLoading, isError } = useMyPermissionsQuery(true)

  if (isLoading) {
    return <div className="workspace-loading">{t('Checking admin access...')}</div>
  }

  if (isError || !data?.canManageUsers) {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}
