import { translateServerMessage } from '../../../shared/i18n/serverMessages'
import { errorMessage } from '../../../shared/lib/errorMessage'
import { NotificationsPanel } from './NotificationsPanel'
import { useEffect, useMemo, useState, type FormEvent, type MouseEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { FlowCanvasBackground } from './FlowCanvasBackground'
import { useCreateProjectMutation } from '../../../entities/project/api/useCreateProjectMutation'
import { useProjectsQuery } from '../../../entities/project/api/useProjectsQuery'
import { EDITION_PRESETS, editionAllows, projectEditionKey, saveProjectEdition, useProjectEditionQuery } from '../../../entities/project/api/useProjectEdition'
import { useOrganizationsQuery } from '../../../entities/organization/api/useOrganizations'
import { useCreateWorkflowMutation } from '../../../entities/workflow/api/useCreateWorkflowMutation'
import { useWorkflowsQuery } from '../../../entities/workflow/api/useWorkflowsQuery'
import {
  useLoginMutation,
  useLogoutMutation,
  useRequestDormantMutation,
  useRequestDormantReactivationMutation,
  useSendEmailCodeMutation,
  useSignupMutation,
  useVerifyEmailCodeMutation,
} from '../../../entities/auth/api/useLoginMutation'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import { useMyPermissionsQuery } from '../../../entities/auth/api/useMyPermissionsQuery'
import { refreshAccessToken, subscribeAuthChange, tokenStorage } from '../../../entities/auth/lib/authSession'
import { SessionWaiting } from '../../../entities/auth/ui/SessionWaiting'
import { RETURN_PARAM, isOwnRoute, rememberReturnPath, safeReturnPath } from '../../../shared/lib/returnPath'
import {
  preloadInventoryRoute,
  preloadPartnersRoute,
  preloadRulesRoute,
  preloadRunsRoute,
  preloadSalesRoute,
  preloadBillingRoute,
  preloadReceivablesRoute,
  preloadPayablesRoute,
  preloadCrmRoute,
  preloadOverviewRoute,
  preloadTemplatesRoute,
} from '../../../app/router/routePreload'
import { preloadWorkspaceExperience } from '../../workspace/ui/workspacePreload'
import { OWN_DATA_START_ID, OWN_DATA_START_PARAM, OWN_DATA_START_VALUE } from '../../../features/sample-start/model/ownData'
import { importGuidePath } from '../../../features/import-guide/model/importGuide'
import { StartFromSample } from '../../../features/sample-start/ui/StartFromSample'
import { StartFromDescription } from '../../../features/sample-start/ui/StartFromDescription'
import { showsDemoLogin } from '../model/demoLogin'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

type DashboardProps = {
  onLogout: () => void
  onRequestDormant: () => void
  isLoggingOut: boolean
}

function Dashboard({ onLogout, onRequestDormant, isLoggingOut }: DashboardProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  // Reached through "내 자료로 시작하기": the project made here opens the import guide (items → BOM → stock).
  const [searchParams] = useSearchParams()
  const ownDataStart = searchParams.get(OWN_DATA_START_PARAM) === OWN_DATA_START_VALUE
  const currentUserQuery = useCurrentUserQuery()
  const currentUser = currentUserQuery.data
  const permissionsQuery = useMyPermissionsQuery(!!currentUser)

  const {
    data: projects = [],
    isLoading: isProjectsLoading,
    isError: isProjectsError,
    error: projectsError,
  } = useProjectsQuery()

  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [projectName, setProjectName] = useState('')
  const [projectDesc, setProjectDesc] = useState('')
  const [organizationId, setOrganizationId] = useState('')
  // What the new project is for (ADR-059 decision 5): everything opens the flow editor, ERP the partners screen.
  const [purpose, setPurpose] = useState<keyof typeof EDITION_PRESETS>('all')
  // Team organizations only; without a choice the project goes to the creator's personal one (OR6).
  const teamOrganizations = (useOrganizationsQuery().data ?? []).filter((organization) => organization.organizationType === 'team')
  const chosenOrganizationId = teamOrganizations.some((organization) => organization.organizationId === organizationId) ? organizationId : ''
  const [workflowName, setWorkflowName] = useState('')
  const [workflowDesc, setWorkflowDesc] = useState('')

  const createProjectMutation = useCreateProjectMutation()
  const createWorkflowMutation = useCreateWorkflowMutation()

  const selectedProject = projects.find((project) => project.projectId === selectedProjectId)
  // The selected project's edition (ADR-059): its menus, and whether it has process flows at all.
  // Until it is known, the menus of a module and the workflow list wait; a server without editions answers with an error, and then
  // everything shows as before.
  const editionQuery = useProjectEditionQuery(selectedProjectId)
  const edition = editionQuery.data
  const editionKnown = editionQuery.isSuccess || editionQuery.isError
  const flowOn = editionAllows(edition, 'flow')

  const projectLinks = useMemo(
    () =>
      selectedProjectId
        ? [
            {
              label: t('Overview'),
              to: `/projects/${selectedProjectId}/overview`,
              preload: preloadOverviewRoute,
            },
            {
              label: t('Inventory'),
              to: `/projects/${selectedProjectId}/inventory`,
              preload: preloadInventoryRoute,
            },
            {
              label: t('Bring in your data'),
              to: importGuidePath(selectedProjectId),
              preload: async () => {},
            },
            {
              label: t('Partners'),
              module: 'erp' as const,
              to: `/projects/${selectedProjectId}/partners`,
              preload: preloadPartnersRoute,
            },
            {
              label: t('Deals'),
              module: 'erp' as const,
              to: `/projects/${selectedProjectId}/crm`,
              preload: preloadCrmRoute,
            },
            {
              label: t('Sales'),
              module: 'erp' as const,
              to: `/projects/${selectedProjectId}/sales`,
              preload: preloadSalesRoute,
            },
            {
              label: t('Invoices'),
              module: 'erp' as const,
              to: `/projects/${selectedProjectId}/billing`,
              preload: preloadBillingRoute,
            },
            {
              label: t('Receivables'),
              module: 'erp' as const,
              to: `/projects/${selectedProjectId}/billing/receivables`,
              preload: preloadReceivablesRoute,
            },
            {
              label: t('Payables'),
              module: 'erp' as const,
              to: `/projects/${selectedProjectId}/billing/payables`,
              preload: preloadPayablesRoute,
            },
            {
              label: t('Runs'),
              module: 'flow' as const,
              to: `/projects/${selectedProjectId}/runs`,
              preload: preloadRunsRoute,
            },
            {
              label: t('Templates'),
              module: 'flow' as const,
              to: `/projects/${selectedProjectId}/templates`,
              preload: preloadTemplatesRoute,
            },
            {
              label: t('Rules'),
              module: 'flow' as const,
              to: `/projects/${selectedProjectId}/rules`,
              preload: preloadRulesRoute,
            },
            {
              label: t('Settings'),
              to: `/projects/${selectedProjectId}/settings`,
              preload: async () => {},
            },
          ].filter((item) => !('module' in item) || (editionKnown && editionAllows(edition, item.module)))
        : [],
    [selectedProjectId, edition, editionKnown]
  )

  useEffect(() => {
    if (!selectedProjectId && projects.length > 0) {
      setSelectedProjectId(projects[0].projectId)
    }
  }, [projects, selectedProjectId])

  const {
    data: workflows = [],
    isLoading: isWorkflowsLoading,
    isError: isWorkflowsError,
    error: workflowsError,
  } = useWorkflowsQuery(flowOn && editionKnown ? selectedProjectId : '')

  async function handleCreateProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!currentUser?.userId) {
      return
    }

    const preload = preloadWorkspaceExperience()
    const name = projectName

    const created = await createProjectMutation.mutateAsync({
      projectName: name,
      ownerId: currentUser.userId,
      projectDesc,
      visibility: 'private',
      organizationId: chosenOrganizationId || undefined,
    })

    setProjectName('')
    setProjectDesc('')
    // The edition is saved and known before the project is selected, so nothing of a module it leaves out is asked for.
    if (purpose !== 'all') {
      const saved = await saveProjectEdition(created.projectId, EDITION_PRESETS[purpose], 0)
      queryClient.setQueryData(projectEditionKey(created.projectId), saved)
    }
    setSelectedProjectId(created.projectId)
    if (ownDataStart) {
      // Items, BOMs and stock are in every edition, so the guide does not depend on the purpose; the first workflow is
      // still made for an edition with flows, so the editor is there once the data is in.
      if (purpose !== 'erp') {
        await createWorkflowMutation.mutateAsync({ projectId: created.projectId, workflowName: name, workflowType: 'main' })
      }
      setPurpose('all')
      navigate(importGuidePath(created.projectId))
      return
    }
    if (purpose === 'erp') {
      setPurpose('all')
      navigate(`/projects/${created.projectId}/partners`)
      return
    }

    // A new project opens straight in the editor with its first workflow, so a first-time user does not have to find
    // the second form. If that step fails the project stays selected and the workflow form shows the error.
    const workflow = await createWorkflowMutation.mutateAsync({
      projectId: created.projectId,
      workflowName: name,
      workflowType: 'main',
    })

    await preload
    navigate(`/projects/${workflow.projectId}/workflows/${workflow.workflowId}`)
  }

  async function handleCreateWorkflow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!selectedProjectId) {
      return
    }

    const preload = preloadWorkspaceExperience()

    const created = await createWorkflowMutation.mutateAsync({
      projectId: selectedProjectId,
      workflowName,
      workflowDesc,
      workflowType: 'main',
    })

    setWorkflowName('')
    setWorkflowDesc('')

    await preload
    navigate(`/projects/${created.projectId}/workflows/${created.workflowId}`)
  }

  const initials = (currentUser?.userName ?? '?').trim().slice(0, 2).toUpperCase()

  return (
    <div className="home-page min-h-[100svh] bg-[var(--hp-bg)] px-4 pt-8 pb-40 text-[var(--hp-text)] sm:px-8 min-[901px]:pt-16">
      <div className="mx-auto max-w-[1080px]">
        <header className="mb-10 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[17px] font-extrabold tracking-tight">
            Flow<span className="text-[var(--accent)]">Mat</span>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-1.5 whitespace-nowrap">
            <button
              type="button"
              onClick={onRequestDormant}
              className="rounded-[10px] px-3.5 py-2 text-[13px] font-medium text-[var(--hp-muted)] transition hover:bg-[var(--hp-card)] hover:text-[var(--hp-danger)]"
            >
              {t('Dormant')}
            </button>

            <Link
              to="/account/password"
              className="rounded-[10px] px-3.5 py-2 text-[13px] font-medium text-[var(--hp-muted)] transition hover:bg-[var(--hp-card)] hover:text-[var(--hp-text)]"
            >
              {t('Change password')}
            </Link>

            <Link
              to="/organizations"
              className="rounded-[10px] px-3.5 py-2 text-[13px] font-medium text-[var(--hp-muted)] transition hover:bg-[var(--hp-card)] hover:text-[var(--hp-text)]"
            >
              {t('Organizations')}
            </Link>

            {permissionsQuery.data?.canManageUsers && (
              <Link
                to="/admin"
                className="rounded-[10px] px-3.5 py-2 text-[13px] font-medium text-[var(--hp-muted)] transition hover:bg-[var(--hp-card)] hover:text-[var(--hp-text)]"
              >
                {t('Admin')}
              </Link>
            )}

            <button
              type="button"
              onClick={onLogout}
              disabled={isLoggingOut}
              className="rounded-[10px] px-3.5 py-2 text-[13px] font-medium text-[var(--hp-muted)] transition hover:bg-[var(--hp-card)] hover:text-[var(--hp-text)]"
            >
              {t('Logout')}
            </button>

            <div className="ml-1.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[var(--accent-bg)] text-xs font-bold text-[var(--accent)]">
              {initials}
            </div>
          </div>
        </header>

        <h1 className="mb-1.5 text-2xl font-bold tracking-tight">
          {currentUser ? t('Hello, {userName}', { userName: currentUser.userName }) : t('Hello')}
        </h1>
        <p className="mb-8 text-[14.5px] text-[var(--hp-muted)]">
          {t("Let's get your production flow in order today.")}
        </p>

        {currentUser?.userId && <NotificationsPanel userId={currentUser.userId} />}

        {projectLinks.length > 0 && (
          <div className="mb-8 flex flex-wrap gap-2">
            {projectLinks.map((item) => (
              <Link
                key={item.label}
                to={item.to}
                onMouseEnter={() => void item.preload()}
                onFocus={() => void item.preload()}
                className="rounded-full border border-[var(--hp-line)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--hp-muted)] transition hover:border-[var(--accent)] hover:text-[var(--hp-text)]"
              >
                {item.label}
              </Link>
            ))}
          </div>
        )}

        <div className="mb-10 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <form
            id={OWN_DATA_START_ID}
            onSubmit={(event) => void handleCreateProject(event)}
            className="flex h-full min-w-0 flex-col rounded-2xl bg-[var(--hp-card)] p-5 ring-1 ring-transparent transition focus-within:bg-[var(--hp-card-2)] focus-within:ring-[var(--accent)]"
          >
            <label className="mb-1 block text-[13px] font-semibold">
              {t('New project')}
            </label>
            <p className="mb-3 text-xs text-[var(--hp-muted)]">
              {ownDataStart
                ? t('Opens the guide for bringing in your items, BOMs and stock.')
                : purpose === 'erp' ? t('Opens the partners screen, without a workflow.') : t('Also makes the first workflow and opens the editor.')}
            </p>

            <input
              value={projectName}
              onChange={(event) => setProjectName(event.target.value)}
              placeholder={t('Project name')}
              required
              className="mb-2 w-full rounded-[11px] border-2 border-[var(--hp-line)] bg-[var(--hp-bg)] px-3.5 py-2.5 text-sm text-[var(--hp-text)] outline-none placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
            />

            <textarea
              value={projectDesc}
              onChange={(event) => setProjectDesc(event.target.value)}
              placeholder={t('Description (optional)')}
              rows={2}
              className="mb-2 w-full resize-none rounded-[11px] border-2 border-[var(--hp-line)] bg-[var(--hp-bg)] px-3.5 py-2.5 text-sm text-[var(--hp-text)] outline-none placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
            />

            <select
              aria-label={t('What it is for')}
              value={purpose}
              onChange={(event) => setPurpose(event.target.value as keyof typeof EDITION_PRESETS)}
              className="mb-2 w-full rounded-[11px] border-2 border-[var(--hp-line)] bg-[var(--hp-bg)] px-3.5 py-2.5 text-sm text-[var(--hp-text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="all">{t('Everything: ERP, MES, workflows')}</option>
              <option value="erp">{t('ERP only: partners, sales, purchasing, invoices (no workflows)')}</option>
              <option value="mes">{t('MES and workflows')}</option>
            </select>

            {teamOrganizations.length > 0 && (
              <select
                aria-label={t('Organization')}
                value={chosenOrganizationId}
                onChange={(event) => setOrganizationId(event.target.value)}
                className="mb-2 w-full rounded-[11px] border-2 border-[var(--hp-line)] bg-[var(--hp-bg)] px-3.5 py-2.5 text-sm text-[var(--hp-text)] outline-none focus:border-[var(--accent)]"
              >
                <option value="">{t('Personal workspace (default)')}</option>
                {teamOrganizations.map((organization) => (
                  <option key={organization.organizationId} value={organization.organizationId}>
                    {organization.organizationName}
                  </option>
                ))}
              </select>
            )}

            <button
              type="submit"
              disabled={createProjectMutation.isPending || createWorkflowMutation.isPending || !currentUser?.userId}
              className="mt-auto flex h-11 w-full items-center justify-center rounded-[11px] bg-[var(--accent-strong)] text-sm font-bold text-[var(--on-accent)] transition hover:brightness-90 active:scale-[0.98] disabled:opacity-60"
            >
              {createProjectMutation.isPending ? t('Creating...') : t('Create')}
            </button>

            {createProjectMutation.isError && (
              <p className="mt-2 text-[12.5px] text-[var(--hp-danger)]">
                {errorMessage(createProjectMutation.error, t('Could not create the project.'))}
              </p>
            )}
          </form>

          {flowOn ? <form
            onSubmit={(event) => void handleCreateWorkflow(event)}
            className="flex h-full min-w-0 flex-col rounded-2xl bg-[var(--hp-card)] p-5 ring-1 ring-transparent transition focus-within:bg-[var(--hp-card-2)] focus-within:ring-[var(--accent)]"
          >
            <label
              className="mb-3.5 flex min-w-0 items-baseline gap-1.5 text-[13px] font-semibold"
              title={selectedProjectId}
            >
              <span className="flex-shrink-0">{t('New workflow')}</span>
              <span className="truncate text-xs font-normal text-[var(--hp-faint)]">
                {selectedProject
                  ? `· ${selectedProject.projectName}`
                  : t('· choose a project first')}
              </span>
            </label>

            <input
              value={workflowName}
              onChange={(event) => setWorkflowName(event.target.value)}
              placeholder={t('Workflow name')}
              required
              className="mb-2 w-full rounded-[11px] border-2 border-[var(--hp-line)] bg-[var(--hp-bg)] px-3.5 py-2.5 text-sm text-[var(--hp-text)] outline-none placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
            />

            <textarea
              value={workflowDesc}
              onChange={(event) => setWorkflowDesc(event.target.value)}
              placeholder={t('Description (optional)')}
              rows={2}
              className="mb-2 w-full resize-none rounded-[11px] border-2 border-[var(--hp-line)] bg-[var(--hp-bg)] px-3.5 py-2.5 text-sm text-[var(--hp-text)] outline-none placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
            />

            <button
              type="submit"
              disabled={!selectedProjectId || createWorkflowMutation.isPending}
              className="mt-auto flex h-11 w-full items-center justify-center rounded-[11px] bg-[var(--accent-strong)] text-sm font-bold text-[var(--on-accent)] transition hover:brightness-90 active:scale-[0.98] disabled:opacity-60"
            >
              {createWorkflowMutation.isPending ? t('Creating...') : t('Create')}
            </button>

            {createWorkflowMutation.isError && (
              <p className="mt-2 text-[12.5px] text-[var(--hp-danger)]">
                {errorMessage(createWorkflowMutation.error, t('Could not create the workflow.'))}
              </p>
            )}
          </form> : <section aria-label={t('Start with ERP')} className="flex h-full min-w-0 flex-col rounded-2xl bg-[var(--hp-card)] p-5">
            <h2 className="mb-1 text-[13px] font-semibold">{t('Start with ERP')}</h2>
            <p className="mb-3 text-xs text-[var(--hp-muted)]">{t('This project is used without workflows. Add partners, then go on to quotes and orders, shipments, sales invoices and payments.')}</p>
            <div className="flex flex-wrap gap-2">
              {projectLinks.filter((item) => item.module === 'erp').map((item) => (
                <Link key={item.label} to={item.to} className="rounded-full border border-[var(--hp-line)] px-3 py-1 text-[12.5px] text-[var(--hp-muted)] hover:border-[var(--accent)] hover:text-[var(--hp-text)]">
                  {item.label}
                </Link>
              ))}
            </div>
          </section>}

          <StartFromSample ownerId={currentUser?.userId} />
          <StartFromDescription ownerId={currentUser?.userId} />
        </div>

        <div className="mb-3.5 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--hp-muted)]">{t('Projects')}</h2>
        </div>

        {isProjectsLoading && (
          <p className="mb-4 text-sm text-[var(--hp-muted)]">{t('Loading...')}</p>
        )}

        {isProjectsError && (
          <p className="mb-4 text-sm text-[var(--hp-danger)]">
            {errorMessage(projectsError, t('Could not load the projects.'))}
          </p>
        )}

        {!isProjectsLoading && !isProjectsError && projects.length === 0 && (
          <p className="mb-4 text-sm text-[var(--hp-faint)]">
            {t('No projects yet. Create one above.')}
          </p>
        )}

        <div className="mb-10 flex gap-3 overflow-x-auto pb-1 [scrollbar-width:thin]">
          {projects.map((project) => {
            const isSelected = project.projectId === selectedProjectId

            return (
              <button
                key={project.projectId}
                type="button"
                title={project.projectId}
                onClick={() => setSelectedProjectId(project.projectId)}
                className={`flex-shrink-0 basis-[220px] rounded-2xl p-5 text-left transition hover:-translate-y-0.5 ${
                  isSelected
                    ? 'border-[1.5px] border-[var(--accent)] bg-[var(--accent-bg)]'
                    : 'border-[1.5px] border-transparent bg-[var(--hp-card)] hover:bg-[var(--hp-card-2)]'
                }`}
              >
                <div className="mb-1 truncate text-[14.5px] font-bold">
                  {project.projectName}
                </div>

                {/* No internal id on the card: a first-time user has no use for a UUID (it stays in the card's tooltip). */}
                <div className="mb-3.5" />

                <div className="flex items-center gap-1.5">
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      project.projectStatus?.toLowerCase() === 'active'
                        ? 'bg-[#4ade80]'
                        : 'bg-[var(--hp-faint)]'
                    }`}
                  />
                  <span className="text-xs font-medium text-[var(--hp-muted)]">
                    {nameOf('projectStatus', project.projectStatus)}
                  </span>
                </div>
              </button>
            )
          })}
        </div>

        {flowOn && <>
        <div className="mb-3.5 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--hp-muted)]">{t('Workflows')}</h2>
        </div>

        {!selectedProjectId && (
          <p className="text-sm text-[var(--hp-faint)]">
            {t('Choose a project first.')}
          </p>
        )}

        {selectedProjectId && isWorkflowsLoading && (
          <p className="text-sm text-[var(--hp-muted)]">{t('Loading...')}</p>
        )}

        {selectedProjectId && isWorkflowsError && (
          <p className="text-sm text-[var(--hp-danger)]">
            {errorMessage(workflowsError, t('Could not load the workflows.'))}
          </p>
        )}

        {selectedProjectId &&
          !isWorkflowsLoading &&
          !isWorkflowsError &&
          workflows.length === 0 && (
            <p className="text-sm text-[var(--hp-faint)]">
              {t('This project has no workflows yet.')}
            </p>
          )}

        <div className="flex flex-col gap-1.5">
          {workflows.map((workflow) => (
            <Link
              key={workflow.workflowId}
              to={`/projects/${workflow.projectId}/workflows/${workflow.workflowId}`}
              onMouseEnter={() => void preloadWorkspaceExperience()}
              onFocus={() => void preloadWorkspaceExperience()}
              className="group flex items-center justify-between rounded-[14px] bg-[var(--hp-card)] py-3.5 pl-[18px] pr-[18px] no-underline transition hover:bg-[var(--hp-card-2)] hover:pl-[22px]"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent-bg)] text-[15px] text-[var(--accent)]">
                  ⇢
                </div>

                <div className="min-w-0">
                  <div className="truncate text-[14.5px] font-semibold text-[var(--hp-text)]">
                    {workflow.workflowName}
                  </div>
                  <div className="mt-0.5 truncate text-[12.5px] text-[var(--hp-faint)]">
                    {nameOf('workflowStatus', workflow.workflowStatus)} · {nameOf('workflowType', workflow.workflowType)}
                  </div>
                </div>
              </div>

              <span className="ml-3 flex-shrink-0 text-[15px] text-[var(--hp-faint)] transition group-hover:translate-x-1 group-hover:text-[var(--accent)]">
                →
              </span>
            </Link>
          ))}
        </div>
        </>}
      </div>
    </div>
  )
}

/** Leaves the sign-in screen for the page the person came from. */
function ReturnTo({ path }: { path: string }) {
  const navigate = useNavigate()
  useEffect(() => {
    rememberReturnPath(null)
    if (isOwnRoute(path)) navigate(path, { replace: true })
    else window.location.replace(path)
  }, [navigate, path])
  return <div className="workspace-loading">{t('Going back to where you were...')}</div>
}

export function HomeRoute() {
  const [searchParams] = useSearchParams()
  const returnPath = safeReturnPath(searchParams.get(RETURN_PARAM))
  const [isLoggedIn, setIsLoggedIn] = useState(
    () => !!tokenStorage.getAccess()
  )
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login')
  const [authUserId, setAuthUserId] = useState('')
  const [authUserName, setAuthUserName] = useState('')
  const [authNickname, setAuthNickname] = useState('')
  const [authEmail, setAuthEmail] = useState('')
  const [authEmailCode, setAuthEmailCode] = useState('')
  const [authTel, setAuthTel] = useState('')
  const [authBirth, setAuthBirth] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [isEmailVerified, setIsEmailVerified] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [authInfo, setAuthInfo] = useState<string | null>(null)
  const [showDormantHelp, setShowDormantHelp] = useState(false)

  const loginMutation = useLoginMutation()
  const signupMutation = useSignupMutation()
  const logoutMutation = useLogoutMutation()
  const requestDormantMutation = useRequestDormantMutation()
  const requestDormantReactivationMutation =
    useRequestDormantReactivationMutation()
  const sendEmailCodeMutation = useSendEmailCodeMutation()
  const verifyEmailCodeMutation = useVerifyEmailCodeMutation()

  useEffect(
    () =>
      subscribeAuthChange(() => {
        setIsLoggedIn(!!tokenStorage.getAccess())
      }),
    []
  )

  const [restoring, setRestoring] = useState(() => !tokenStorage.getAccess() && tokenStorage.hasRefreshSessionHint())
  const [, setEnded] = useState(false)

  useEffect(() => {
    if (!tokenStorage.getAccess() && tokenStorage.hasRefreshSessionHint()) {
      void refreshAccessToken().then(() => setRestoring(false))
    }
  }, [])

  useEffect(() => {
    if (authMode !== 'signup') {
      return
    }

    setIsEmailVerified(false)
    setAuthEmailCode('')
  }, [authEmail, authMode])

  useEffect(() => {
    if (!isLoggedIn) rememberReturnPath(returnPath)
  }, [isLoggedIn, returnPath])

  function resetAuthMessages() {
    setAuthError(null)
    setAuthInfo(null)
    setShowDormantHelp(false)
  }

  function changeAuthMode(mode: 'login' | 'signup') {
    setAuthMode(mode)
    resetAuthMessages()
    setIsEmailVerified(false)
    setAuthEmailCode('')
  }

  async function handleAuthSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    resetAuthMessages()

    try {
      if (authMode === 'login') {
        await loginMutation.mutateAsync({
          userIdOrEmail: authUserId.trim(),
          password: authPassword,
        })
      } else {
        if (!isEmailVerified) {
          throw new Error(t('Verify your e-mail before signing up.'))
        }

        await signupMutation.mutateAsync({
          userId: authUserId.trim(),
          userName: authUserName.trim(),
          userNickname: authNickname.trim(),
          userEmail: authEmail.trim(),
          userTel: authTel.trim(),
          userBirth: authBirth || null,
          password: authPassword,
        })

        await loginMutation.mutateAsync({
          userIdOrEmail: authUserId.trim(),
          password: authPassword,
        })
      }

      setAuthUserId('')
      setAuthUserName('')
      setAuthNickname('')
      setAuthEmail('')
      setAuthEmailCode('')
      setAuthTel('')
      setAuthBirth('')
      setAuthPassword('')
      setIsEmailVerified(false)
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : error && typeof error === 'object' && 'message' in error
            ? String((error as { message: unknown }).message)
            : t('Could not sign you in or up.')

      setAuthError(translateServerMessage(message))
      setShowDormantHelp(message.toLowerCase().includes('dormant'))
    }
  }

  function handleLogout() {
    void logoutMutation.mutateAsync()
  }

  async function handleSendEmailCode() {
    setAuthError(null)
    setAuthInfo(null)

    try {
      await sendEmailCodeMutation.mutateAsync(authEmail.trim())
      setAuthInfo(t('A verification code was sent to your e-mail.'))
    } catch (error) {
      setAuthError(
        errorMessage(error, t('Could not send the verification code.'))
      )
    }
  }

  async function handleVerifyEmailCode() {
    setAuthError(null)
    setAuthInfo(null)

    try {
      await verifyEmailCodeMutation.mutateAsync({
        userEmail: authEmail.trim(),
        code: authEmailCode.trim(),
      })

      setIsEmailVerified(true)
      setAuthInfo(t('Your e-mail is verified.'))
    } catch (error) {
      setIsEmailVerified(false)
      setAuthError(
        errorMessage(error, t('Could not verify the e-mail.'))
      )
    }
  }

  async function handleDormantReactivationRequest() {
    setAuthError(null)
    setAuthInfo(null)

    try {
      await requestDormantReactivationMutation.mutateAsync(authUserId.trim())
      setAuthInfo(
        t('If the account is dormant, reactivation instructions were sent to its e-mail.')
      )
    } catch (error) {
      setAuthError(
        errorMessage(error, t('Could not request reactivation.'))
      )
    }
  }

  async function handleRequestDormant() {
    setAuthError(null)
    setAuthInfo(null)

    const confirmed = await askConfirm({
      message: t('Make the account dormant and log out now?'),
      action: t('Make dormant'),
    })

    if (!confirmed) {
      return
    }

    try {
      await requestDormantMutation.mutateAsync()
      tokenStorage.clear()
      setIsLoggedIn(false)
      setAuthMode('login')
      setAuthPassword('')
      setAuthInfo(
        t('The account is dormant now. You can log in again through the reactivation e-mail.')
      )
    } catch (error) {
      setAuthError(
        errorMessage(error, t('Could not make the account dormant.'))
      )
    }
  }

  function handleRipple(event: MouseEvent<HTMLButtonElement>) {
    const button = event.currentTarget
    const rect = button.getBoundingClientRect()
    const size = Math.max(rect.width, rect.height)
    const ripple = document.createElement('span')

    ripple.className =
      'pointer-events-none absolute scale-0 rounded-full bg-[var(--hp-bg-deep)]/35 [animation:flowmat-ripple_0.55s_ease-out]'
    ripple.style.width = `${size}px`
    ripple.style.height = `${size}px`
    ripple.style.left = `${event.clientX - rect.left - size / 2}px`
    ripple.style.top = `${event.clientY - rect.top - size / 2}px`

    button.appendChild(ripple)
    window.setTimeout(() => ripple.remove(), 550)
  }

  const isAuthPending =
    loginMutation.isPending ||
    signupMutation.isPending ||
    requestDormantReactivationMutation.isPending ||
    sendEmailCodeMutation.isPending ||
    verifyEmailCodeMutation.isPending

  if (isLoggedIn && returnPath) return <ReturnTo path={returnPath} />

  // A kept sign-in that the server has not answered about is not signed out: no sign-in form, and the address stays.
  if (!isLoggedIn && tokenStorage.hasRefreshSessionHint()) {
    return restoring ? <div className="workspace-loading">{t('Restoring session...')}</div>
      : <SessionWaiting onEnded={() => setEnded(true)} />
  }

  if (!isLoggedIn) {
    return (
      <div className="home-page relative flex min-h-[100svh] items-center justify-center overflow-hidden bg-[var(--hp-bg-deep)] py-10 text-[var(--hp-text)]">
        <FlowCanvasBackground />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(circle at 50% 45%, transparent 0%, transparent 30%, var(--hp-bg-deep) 78%)',
          }}
        />

        <div className="relative z-10 w-full max-w-[420px] px-5">
          <div className="mb-5 flex items-center gap-2 font-mono text-[11px] tracking-wide text-[var(--hp-muted)]">
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--hp-teal)] shadow-[0_0_8px_#3fd4c8] [animation:flowmat-pulse-dot_1.8s_ease-in-out_infinite]" />
            {t('SYSTEM ONLINE')}
          </div>

          <h1 className="mb-1.5 text-[26px] font-bold tracking-tight">
            Flow<span className="text-[var(--accent)]">Mat</span>
          </h1>

          <p className="mb-6 text-[13px] leading-relaxed text-[var(--hp-muted)]">
            {t('Design and follow any process flow at a glance.')}
          </p>

          <form
            onSubmit={(event) => void handleAuthSubmit(event)}
            className="relative rounded-2xl border border-[var(--hp-line)] bg-gradient-to-b from-[var(--hp-card)] to-[var(--hp-card)] p-6 pb-5 shadow-[var(--shadow)]"
          >
            <div className="relative mb-5 flex rounded-[10px] bg-[var(--hp-tint)] p-[3px]">
              <div
                className={`absolute top-[3px] h-[calc(100%-6px)] w-[calc(50%-3px)] rounded-lg bg-[var(--accent-bg)] transition-transform duration-300 ${
                  authMode === 'signup'
                    ? 'translate-x-full'
                    : 'translate-x-0'
                }`}
              />

              <button
                type="button"
                onClick={() => changeAuthMode('login')}
                className={`relative z-10 flex-1 rounded-lg py-2 text-[13px] font-medium transition-colors ${
                  authMode === 'login'
                    ? 'text-[var(--hp-text)]'
                    : 'text-[var(--hp-muted)]'
                }`}
              >
                {t('Login')}
              </button>

              <button
                type="button"
                onClick={() => changeAuthMode('signup')}
                className={`relative z-10 flex-1 rounded-lg py-2 text-[13px] font-medium transition-colors ${
                  authMode === 'signup'
                    ? 'text-[var(--hp-text)]'
                    : 'text-[var(--hp-muted)]'
                }`}
              >
                {t('Sign Up')}
              </button>
            </div>

            {authMode === 'signup' && (
              <>
                <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="auth-user-name" className="mb-1.5 block text-[11px] font-medium text-[var(--hp-muted)]">
                      {t('Name')}
                    </label>
                    <input
                      id="auth-user-name"
                      value={authUserName}
                      onChange={(event) =>
                        setAuthUserName(event.target.value)
                      }
                      placeholder={t('Jane Doe')}
                      required
                      className="w-full rounded-[9px] border border-[var(--hp-line)] bg-[var(--hp-tint)] px-3 py-2.5 text-sm text-[var(--hp-text)] outline-none transition placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:bg-[var(--accent)]/[0.03] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
                    />
                  </div>

                  <div>
                    <label htmlFor="auth-nickname" className="mb-1.5 block text-[11px] font-medium text-[var(--hp-muted)]">
                      {t('Nickname')}
                    </label>
                    <input
                      id="auth-nickname"
                      value={authNickname}
                      onChange={(event) =>
                        setAuthNickname(event.target.value)
                      }
                      placeholder={t('Nickname')}
                      required
                      className="w-full rounded-[9px] border border-[var(--hp-line)] bg-[var(--hp-tint)] px-3 py-2.5 text-sm text-[var(--hp-text)] outline-none transition placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:bg-[var(--accent)]/[0.03] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
                    />
                  </div>
                </div>

                <div className="mb-3">
                  <label htmlFor="auth-email" className="mb-1.5 block text-[11px] font-medium text-[var(--hp-muted)]">
                    {t('Email')}
                  </label>

                  <div className="flex gap-2">
                    <input
                      id="auth-email"
                      type="email"
                      value={authEmail}
                      onChange={(event) => setAuthEmail(event.target.value)}
                      placeholder="you@company.com"
                      required
                      className="min-w-0 flex-1 rounded-[9px] border border-[var(--hp-line)] bg-[var(--hp-tint)] px-3 py-2.5 text-sm text-[var(--hp-text)] outline-none transition placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:bg-[var(--accent)]/[0.03] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
                    />

                    <button
                      type="button"
                      onClick={() => void handleSendEmailCode()}
                      disabled={
                        !authEmail.trim() ||
                        sendEmailCodeMutation.isPending ||
                        isEmailVerified
                      }
                      className="flex-shrink-0 rounded-[9px] border border-[var(--hp-teal)]/40 px-3 text-xs font-medium text-[var(--hp-teal)] transition hover:bg-[var(--hp-teal)]/10 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {sendEmailCodeMutation.isPending
                        ? t('Sending...')
                        : isEmailVerified
                          ? t('Verified')
                          : t('Send Code')}
                    </button>
                  </div>
                </div>

                <div className="mb-3">
                  <label htmlFor="auth-email-code" className="mb-1.5 block text-[11px] font-medium text-[var(--hp-muted)]">
                    {t('Verification Code')}
                  </label>

                  <div className="flex gap-2">
                    <input
                      id="auth-email-code"
                      value={authEmailCode}
                      onChange={(event) =>
                        setAuthEmailCode(event.target.value)
                      }
                      placeholder={t('Verification code')}
                      required
                      disabled={isEmailVerified}
                      className="min-w-0 flex-1 rounded-[9px] border border-[var(--hp-line)] bg-[var(--hp-tint)] px-3 py-2.5 text-sm text-[var(--hp-text)] outline-none transition placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:bg-[var(--accent)]/[0.03] focus:shadow-[0_0_0_3px_var(--accent-bg)] disabled:opacity-60"
                    />

                    <button
                      type="button"
                      onClick={() => void handleVerifyEmailCode()}
                      disabled={
                        !authEmail.trim() ||
                        !authEmailCode.trim() ||
                        verifyEmailCodeMutation.isPending ||
                        isEmailVerified
                      }
                      className="flex-shrink-0 rounded-[9px] border border-[var(--accent)]/50 px-3 text-xs font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/10 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {verifyEmailCodeMutation.isPending
                        ? t('Verifying...')
                        : isEmailVerified
                          ? t('Verified')
                          : t('Verify')}
                    </button>
                  </div>
                </div>

                <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="auth-tel" className="mb-1.5 block text-[11px] font-medium text-[var(--hp-muted)]">
                      {t('Phone')}
                    </label>
                    <input
                      id="auth-tel"
                      type="tel"
                      value={authTel}
                      onChange={(event) => setAuthTel(event.target.value)}
                      placeholder="010-0000-0000"
                      required
                      className="w-full rounded-[9px] border border-[var(--hp-line)] bg-[var(--hp-tint)] px-3 py-2.5 text-sm text-[var(--hp-text)] outline-none transition placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:bg-[var(--accent)]/[0.03] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
                    />
                  </div>

                  <div>
                    <label htmlFor="auth-birth" className="mb-1.5 block text-[11px] font-medium text-[var(--hp-muted)]">
                      {t('Birth (optional)')}
                    </label>
                    <input
                      id="auth-birth"
                      type="date"
                      value={authBirth}
                      onChange={(event) => setAuthBirth(event.target.value)}
                      className="w-full rounded-[9px] border border-[var(--hp-line)] bg-[var(--hp-tint)] px-3 py-2.5 text-sm text-[var(--hp-text)] outline-none transition focus:border-[var(--accent)] focus:bg-[var(--accent)]/[0.03] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
                    />
                  </div>
                </div>
              </>
            )}

            <div className="mb-3">
              <label htmlFor="auth-user-id" className="mb-1.5 block text-[11px] font-medium text-[var(--hp-muted)]">
                {authMode === 'login' ? t('User ID or email') : t('User ID')}
              </label>

              <input
                id="auth-user-id"
                value={authUserId}
                onChange={(event) => setAuthUserId(event.target.value)}
                placeholder={
                  authMode === 'login'
                    ? 'demo-owner'
                    : t('Choose a user ID')
                }
                required
                className="w-full rounded-[9px] border border-[var(--hp-line)] bg-[var(--hp-tint)] px-3 py-2.5 text-sm text-[var(--hp-text)] outline-none transition placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:bg-[var(--accent)]/[0.03] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
              />
            </div>

            <div className="mb-1">
              <label htmlFor="auth-password" className="mb-1.5 block text-[11px] font-medium text-[var(--hp-muted)]">
                {t('Password')}
              </label>

              <input
                id="auth-password"
                type="password"
                value={authPassword}
                onChange={(event) => setAuthPassword(event.target.value)}
                placeholder="••••••••"
                required
                minLength={authMode === 'signup' ? 8 : undefined}
                aria-describedby={authMode === 'signup' ? 'signup-password-rule' : undefined}
                className="w-full rounded-[9px] border border-[var(--hp-line)] bg-[var(--hp-tint)] px-3 py-2.5 text-sm text-[var(--hp-text)] outline-none transition placeholder:text-[var(--hp-faint)] focus:border-[var(--accent)] focus:bg-[var(--accent)]/[0.03] focus:shadow-[0_0_0_3px_var(--accent-bg)]"
              />
              {authMode === 'signup' && (
                <p id="signup-password-rule" className="mt-1 text-[11px] text-[var(--hp-muted)]">
                  {t('At least 8 characters, not your user ID or e-mail')}
                </p>
              )}
            </div>

            {authError && (
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--hp-danger)]">
                {authError}
              </p>
            )}

            {authInfo && (
              <p className="mt-2 text-[13px] leading-relaxed text-[var(--hp-teal)]">
                {authInfo}
              </p>
            )}

            {authMode === 'login' && showDormantHelp && (
              <button
                type="button"
                onClick={() => void handleDormantReactivationRequest()}
                disabled={
                  !authUserId.trim() ||
                  requestDormantReactivationMutation.isPending
                }
                className="mt-3 w-full rounded-[9px] border border-[var(--hp-teal)]/40 py-2.5 text-xs font-semibold text-[var(--hp-teal)] transition hover:bg-[var(--hp-teal)]/10 disabled:opacity-50"
              >
                {requestDormantReactivationMutation.isPending
                  ? t('Sending Reactivation Email...')
                  : t('Send Reactivation Email')}
              </button>
            )}

            <button
              type="submit"
              onClick={handleRipple}
              disabled={
                isAuthPending ||
                (authMode === 'signup' && !isEmailVerified)
              }
              className="relative mt-3 w-full overflow-hidden rounded-[9px] bg-[var(--accent-strong)] py-2.5 text-sm font-semibold text-[var(--on-accent)] transition hover:brightness-90 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loginMutation.isPending || signupMutation.isPending
                ? t('Working...')
                : authMode === 'login'
                  ? t('Log in')
                  : t('Create account')}
            </button>

            <div className="mt-4 text-center text-xs text-[var(--hp-muted)]">
              {authMode === 'login'
                ? t('No account yet? ')
                : t('Already have an account? ')}

              <button
                type="button"
                onClick={() =>
                  changeAuthMode(
                    authMode === 'login' ? 'signup' : 'login'
                  )
                }
                className="text-xs text-[var(--hp-teal)]"
              >
                {authMode === 'login' ? t('Sign Up') : t('Login')}
              </button>
            </div>
          </form>

          {showsDemoLogin(import.meta.env) && (
            <p className="mt-3.5 text-center font-mono text-[11px] text-[var(--hp-faint)]">
              demo-owner / demo1234
            </p>
          )}
        </div>
      </div>
    )
  }

  return (
    <Dashboard
      onLogout={handleLogout}
      onRequestDormant={() => void handleRequestDormant()}
      isLoggingOut={logoutMutation.isPending}
    />
  )
}
