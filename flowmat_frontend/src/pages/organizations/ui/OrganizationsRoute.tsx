import { dateLocale } from '../../../shared/lib/dateLocale'
import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useCurrentUserQuery } from '../../../entities/auth/api/useCurrentUserQuery'
import {
  type OrganizationDto,
  type OrganizationMemberDto,
  useCreateOrganizationMutation,
  useOrganizationMemberMutations,
  useOrganizationMembersQuery,
  useOrganizationProjectsQuery,
  useOrganizationsQuery,
} from '../../../entities/organization/api/useOrganizations'
import { errorMessage } from '../../../shared/lib/errorMessage'
import {
  MAX_ORGANIZATION_NAME,
  ORG_ROLES,
  addableRoles,
  canChangeRoles,
  isManager,
  leaveBlock,
  organizationNameError,
  removeBlock,
  roleChangeBlock,
} from '../model/organizationModel'
import { t, nameOf } from '../../../shared/i18n/t'
import { askConfirm } from '../../../shared/ui/ask'

/*
 * Organizations I belong to and their members (docs/domain/organization.md OR2-OR4). Membership here opens no project:
 * project access stays with each project's owner and members.
 */

function Badge({ text }: { text: string }) {
  const colors: Record<string, string> = { owner: '#8b5cf6', admin: '#0ea5e9', member: '#64748b', personal: '#16a34a', team: '#d97706' }
  const color = colors[text] ?? '#64748b'
  return <span className="ui-badge" style={{ background: `${color}22`, color }}>{nameOf(text === 'personal' || text === 'team' ? 'orgType' : 'role', text)}</span>
}

function CreateOrganizationForm({ onCreated }: { onCreated: (organization: OrganizationDto) => void }) {
  const create = useCreateOrganizationMutation()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const problem = organizationNameError(name)
    if (problem) {
      setError(problem)
      return
    }
    setError(null)
    try {
      const created = await create.mutateAsync(name.trim())
      setName('')
      onCreated(created)
    } catch (failure) {
      // Creating is not repeat-safe: a lost reply may still have made it, and the list has been reloaded.
      setError(`${errorMessage(failure)} ${t('Check the list before trying again.')}`)
    }
  }

  return (
    <form aria-label={t('New team organization')} onSubmit={submit} className="ui-grid">
      <strong className="ui-small">{t('New team organization')}</strong>
      <input aria-label={t('Organization name')} value={name} maxLength={MAX_ORGANIZATION_NAME}
        onChange={(event) => setName(event.target.value)} placeholder={t('Plant team')} />
      <button type="submit" disabled={create.isPending}>{create.isPending ? t('Creating...') : t('Create organization')}</button>
      {error && <p role="alert" className="ui-danger ui-small ui-flush">{error}</p>}
    </form>
  )
}

function AddMemberForm({ organizationId, myRole }: { organizationId: string; myRole: string }) {
  const { add } = useOrganizationMemberMutations(organizationId)
  const roles = addableRoles(myRole)
  const [userId, setUserId] = useState('')
  const [role, setRole] = useState<string>('member')
  const [error, setError] = useState<string | null>(null)
  const [added, setAdded] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setAdded(null)
    if (!userId.trim()) {
      setError(t('Give the user ID to add.'))
      return
    }
    try {
      const member = await add.mutateAsync({ userId: userId.trim(), orgRole: role })
      setUserId('')
      setAdded(t('Added {userId} as {orgRole}.', { userId: member.userId, orgRole: nameOf('role', member.orgRole) }))
    } catch (failure) {
      setError(errorMessage(failure))
    }
  }

  return (
    <form aria-label={t('Add organization member')} onSubmit={submit} className="ui-wrap-row">
      <input aria-label={t('User ID')} value={userId} onChange={(event) => setUserId(event.target.value)} placeholder={t('Sign-in ID')} />
      <select aria-label={t('New member role')} value={role} onChange={(event) => setRole(event.target.value)}>
        {roles.map((option) => <option key={option} value={option}>{nameOf('role', option)}</option>)}
      </select>
      <button type="submit" disabled={add.isPending}>{t('Add member')}</button>
      <span className="inspector-hint ui-hint--full">{t('Adding someone opens none of the organization\'s projects.')}</span>
      {error && <p role="alert" className="ui-danger ui-small ui-flush">{error}</p>}
      {added && <p role="status" className="ui-small ui-flush">{added}</p>}
    </form>
  )
}

function MembersTable({ organization, me }: { organization: OrganizationDto; me: string | undefined }) {
  const navigate = useNavigate()
  const membersQuery = useOrganizationMembersQuery(organization.organizationId)
  const members = membersQuery.data ?? []
  const { changeRole, leave, remove } = useOrganizationMemberMutations(organization.organizationId)
  const [roleDraft, setRoleDraft] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const owner = canChangeRoles(organization.myRole)
  const busy = changeRole.isPending || leave.isPending || remove.isPending

  async function act(action: () => Promise<unknown>, done: string, after?: () => void) {
    setError(null)
    setNotice(null)
    try {
      await action()
      setNotice(done)
      after?.()
    } catch (failure) {
      setError(errorMessage(failure))
    }
  }

  function saveRole(member: OrganizationMemberDto) {
    const role = roleDraft[member.organizationMemberId] ?? member.orgRole
    void act(() => changeRole.mutateAsync({ organizationMemberId: member.organizationMemberId, orgRole: role }),
      `${member.userId} is now ${role}.`, () => setRoleDraft((draft) => {
        const next = { ...draft }
        delete next[member.organizationMemberId]
        return next
      }))
  }

  async function leaveOrganization(member: OrganizationMemberDto) {
    if (!await askConfirm({ message: t('Leave {organizationName}? Your memberships of its projects end too.', { organizationName: organization.organizationName }),
      action: t('Leave'), danger: true })) return
    void act(() => leave.mutateAsync(member.organizationMemberId), t('You left {organizationName}.', { organizationName: organization.organizationName }),
      () => navigate('/organizations'))
  }

  async function removeMember(member: OrganizationMemberDto) {
    if (!await askConfirm({ message: t('Remove {userId}? Their memberships of this organization\'s projects end too.', { userId: member.userId }),
      action: t('Remove'), danger: true })) return
    void act(() => remove.mutateAsync(member.organizationMemberId), t('Removed {userId}.', { userId: member.userId }))
  }

  if (membersQuery.isLoading) return <p>{t('Loading members...')}</p>
  if (membersQuery.isError) return <p role="alert">{errorMessage(membersQuery.error, t('Members could not be loaded.'))}</p>

  return (
    <div className="ui-grid">
      <table data-width="full" data-size="body" data-density="roomy" aria-label={t('Organization members')}>
        <thead>
          <tr><th>{t('User')}</th><th>{t('Role')}</th><th>{t('Joined')}</th><th><span className="sr-only">{t('Row actions')}</span></th></tr>
        </thead>
        <tbody>
          {members.map((member) => {
            const self = member.userId === me
            const draft = roleDraft[member.organizationMemberId] ?? member.orgRole
            const roleProblem = roleChangeBlock(member, draft, members)
            const leaveProblem = self ? leaveBlock(member, members) : null
            const removeProblem = self ? null : removeBlock(organization.myRole, member, members)
            return (
              <tr key={member.organizationMemberId}>
                <td>{member.userId}{self && <span className="inspector-hint"> {t('(you)')}</span>}</td>
                <td>
                  {owner ? (
                    <span className="ui-inline-flex">
                      <select aria-label={t('Role of {userId}', { userId: member.userId })} value={draft}
                        onChange={(event) => setRoleDraft((current) => ({ ...current, [member.organizationMemberId]: event.target.value }))}>
                        {ORG_ROLES.map((option) => <option key={option} value={option}>{nameOf('role', option)}</option>)}
                      </select>
                      {draft !== member.orgRole && (
                        <button type="button" disabled={busy || roleProblem !== null} title={roleProblem ?? undefined}
                          onClick={() => saveRole(member)}>{t('Save role')}</button>
                      )}
                    </span>
                  ) : <Badge text={member.orgRole} />}
                  {draft !== member.orgRole && roleProblem && <div className="inspector-hint ui-caption">{roleProblem}</div>}
                </td>
                <td>{member.joinedAt ? new Date(member.joinedAt).toLocaleDateString(dateLocale()) : ''}</td>
                <td>
                  {self ? (
                    <button type="button" disabled={busy || leaveProblem !== null} title={leaveProblem ?? undefined}
                      onClick={() => leaveOrganization(member)}>{t('Leave')}</button>
                  ) : isManager(organization.myRole) && removeProblem === null ? (
                    <button type="button" disabled={busy} onClick={() => removeMember(member)}>{t('Remove')}</button>
                  ) : null}
                  {self && leaveProblem && <div className="inspector-hint ui-caption">{leaveProblem}</div>}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {error && <p role="alert" className="ui-danger ui-small ui-flush">{error}</p>}
      {notice && <p role="status" className="ui-small ui-flush">{notice}</p>}
    </div>
  )
}

function OrganizationProjects({ organization }: { organization: OrganizationDto }) {
  const projectsQuery = useOrganizationProjectsQuery(organization.organizationId, true)
  const projects = projectsQuery.data ?? []
  return (
    <section aria-label={t('Organization projects')} className="ui-grid">
      <h3 className="ui-flush">{t('Projects')}</h3>
      <p className="inspector-hint ui-flush ui-caption">
        {t('Names, status and owners only. Seeing a project here does not open it; ask its owner to add you.')}
      </p>
      {projectsQuery.isError && <p role="alert">{errorMessage(projectsQuery.error, t('Projects could not be loaded.'))}</p>}
      {projectsQuery.isSuccess && projects.length === 0 && <p className="ui-flush">{t('No projects yet.')}</p>}
      {projects.length > 0 && (
        <table aria-label={t('Projects')} data-width="full" data-size="body" data-density="roomy">
          <thead><tr><th>{t('Project')}</th><th>{t('Status')}</th><th>{t('Owner')}</th></tr></thead>
          <tbody>
            {projects.map((project) => (
              <tr key={project.projectId}>
                <td>{project.projectName}</td>
                <td>{nameOf('projectStatus', project.projectStatus)}</td>
                <td>{project.ownerId}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

function OrganizationDetail({ organization, me }: { organization: OrganizationDto; me: string | undefined }) {
  const manager = isManager(organization.myRole)
  return (
    <section aria-label={t('Organization {organizationName}', { organizationName: organization.organizationName })} className="ui-card">
      <header className="ui-head">
        <h2 className="ui-flush">{organization.organizationName}</h2>
        <Badge text={organization.organizationType} />
        <span className="ui-small ui-dim">{t('Your role: {role}', { role: organization.myRole })}</span>
      </header>
      {organization.organizationType === 'personal' && (
        <p className="inspector-hint ui-flush ui-small">
          {t('Your personal workspace. New projects go here unless another organization is chosen.')}
        </p>
      )}
      <section aria-label={t('Members')} className="ui-grid">
        <h3 className="ui-flush">{t('Members')}</h3>
        <MembersTable organization={organization} me={me} />
        {manager && <AddMemberForm organizationId={organization.organizationId} myRole={organization.myRole} />}
      </section>
      {manager ? <OrganizationProjects organization={organization} /> : (
        <p className="inspector-hint ui-flush ui-small">{t('Only owners and admins see the organization\'s project list.')}</p>
      )}
    </section>
  )
}

export function OrganizationsRoute() {
  const { organizationId } = useParams<{ organizationId?: string }>()
  const navigate = useNavigate()
  const organizationsQuery = useOrganizationsQuery()
  const me = useCurrentUserQuery().data?.userId
  const organizations = organizationsQuery.data ?? []
  const selected = organizationId
    ? organizations.find((organization) => organization.organizationId === organizationId)
    : organizations[0]

  return (
    <div className="app-page ui-page--screen ui-page--start">
      <header className="ui-head--page">
        <Link to="/" className="ui-back-link ui-back-link--plain">{t('← Home')}</Link>
        <h1 className="ui-flush">{t('Organizations')}</h1>
      </header>
      <p className="inspector-hint ui-flush ui-small">
        {t('An organization groups projects and people. Being a member opens none of its projects; each project keeps its own members.')}
      </p>
      <div className="ui-flex-split">
        <div className="ui-card ui-flex-side">
          <nav aria-label={t('Your organizations')}>
            {organizationsQuery.isLoading && <p>{t('Loading...')}</p>}
            {organizationsQuery.isError && <p role="alert">{errorMessage(organizationsQuery.error, t('Organizations could not be loaded.'))}</p>}
            <ul className="ui-nav-list">
              {organizations.map((organization) => {
                const current = organization.organizationId === selected?.organizationId
                return (
                  <li key={organization.organizationId}>
                    <Link to={`/organizations/${encodeURIComponent(organization.organizationId)}`} aria-current={current ? 'page' : undefined}
                      className={current ? 'ui-nav-link ui-nav-link--current' : 'ui-nav-link'}>
                      <span>{organization.organizationName}</span>
                      <Badge text={organization.organizationType} />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </nav>
          <CreateOrganizationForm onCreated={(created) => navigate(`/organizations/${encodeURIComponent(created.organizationId)}`)} />
        </div>
        <div className="ui-flex-main">
          {selected ? <OrganizationDetail key={selected.organizationId} organization={selected} me={me} />
            : organizationsQuery.isSuccess && organizationId ? (
              <p role="status">{t('This organization is not in your list; you may have left it or never joined.')}</p>
            ) : organizationsQuery.isSuccess ? <p>{t('You are not in any organization yet.')}</p> : null}
        </div>
      </div>
    </div>
  )
}
