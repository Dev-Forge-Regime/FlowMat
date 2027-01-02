import { Fragment, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Link, NavLink, Outlet, useLocation, useMatch, useNavigate } from 'react-router-dom'
import { useLogoutMutation } from '../../entities/auth/api/useLoginMutation'
import { useCurrentUserQuery } from '../../entities/auth/api/useCurrentUserQuery'
import { useMyPermissionsQuery } from '../../entities/auth/api/useMyPermissionsQuery'
import { useProjectEditionQuery } from '../../entities/project/api/useProjectEdition'
import { useProjectsQuery } from '../../entities/project/api/useProjectsQuery'
import { t } from '../../shared/i18n/t'
import { mayLeave } from '../../shared/lib/leaveGuard'
import { ThemeModeControl } from '../providers/ThemeModeControl'
import { MovedNotice } from './MovedNotice'
import { navGroups, pathInProject } from './navModel'
import './shell.css'

const PROJECT_KEY = 'flowmat.project'
const CLOSED_KEY = 'flowmat.menu-closed'

function useMedia(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const list = window.matchMedia(query)
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    () => window.matchMedia(query).matches,
  )
}

/** The signed-in person's menu: theme, language, password, administration and signing out. */
function AccountMenu() {
  const navigate = useNavigate()
  const user = useCurrentUserQuery().data
  const canAdmin = useMyPermissionsQuery(!!user).data?.canManageUsers
  const logout = useLogoutMutation()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  return (
    <div
      className="shell-account"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        event.stopPropagation()
        setOpen(false)
        root.current?.querySelector('button')?.focus()
      }}
    >
      <button type="button" className="shell-account__toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="shell-account__name">{user?.userName ?? t('Account')}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className="shell-account__panel">
          <ThemeModeControl className="shell-account__choices" />
          <Link to="/account/password" className="shell-link" onClick={() => setOpen(false)}>{t('Change password')}</Link>
          {canAdmin && <Link to="/admin" className="shell-link" onClick={() => setOpen(false)}>{t('Admin')}</Link>}
          <button
            type="button"
            className="shell-link"
            disabled={logout.isPending}
            onClick={async () => {
              if (!await mayLeave()) return
              await logout.mutateAsync()
              navigate('/')
            }}
          >
            {t('Logout')}
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * The project, the screens and the account menu. It asks for the project list only while it is on screen, so a closed
 * menu (the flow editor) adds no requests of its own.
 */
function MainMenu({ urlProjectId, onGo }: { urlProjectId: string; onGo: () => void }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const projectList = useProjectsQuery().data
  const projects = Array.isArray(projectList) ? projectList : []
  const [chosen, setChosen] = useState(() => localStorage.getItem(PROJECT_KEY) ?? '')
  // The project in the address wins; a screen of no project keeps the one seen last.
  const projectId = urlProjectId
    || (projects.some((project) => project.projectId === chosen) ? chosen : projects[0]?.projectId ?? '')
  const editionQuery = useProjectEditionQuery(projectId)
  const groups = navGroups(projectId, editionQuery.data, editionQuery.isSuccess || editionQuery.isError)

  function chooseProject(next: string) {
    setChosen(next)
    localStorage.setItem(PROJECT_KEY, next)
    const to = pathInProject(pathname, next)
    if (to) navigate(to)
  }

  return (
    <>
      {projects.length > 0 && (
        <label className="shell-project">
          <span>{t('Current project')}</span>
          <select className="shell-project__select" value={projectId} onChange={(event) => chooseProject(event.target.value)}>
            {projects.map((project) => (
              <option key={project.projectId} value={project.projectId}>{project.projectName}</option>
            ))}
          </select>
        </label>
      )}
      <nav aria-label={t('Main menu')} className="shell-nav">
        {groups.map((group) => (
          <div key={group.label ?? 'start'} className="shell-group">
            {group.label && <div className="shell-group__label">{t(group.label)}</div>}
            <ul>
              {group.items.map((item) => (
                <li key={item.label}>
                  <NavLink
                    to={item.to}
                    end={item.end}
                    className="shell-link"
                    onClick={onGo}
                    onMouseEnter={() => void item.preload?.()}
                    onFocus={() => void item.preload?.()}
                  >
                    {t(item.label)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
      <AccountMenu />
    </>
  )
}

/**
 * The frame of every signed-in screen: the main menu with the current place, the project and the account menu
 * (docs/design/ui-direction.md). A wide window keeps the menu beside the screen; a narrower one, a closed menu and the
 * flow editor leave a thin strip that opens it over the screen, so the screen keeps its width.
 */
export function AppShell() {
  const { pathname, search } = useLocation()
  // The flow editor and the drawing screen take the window's width: the menu starts closed there.
  const flow = useMatch('/projects/:projectId/workflows/:workflowId')
  const drawingScreen = useMatch('/projects/:projectId/workflows/:workflowId/drawing')
  const editor = flow ?? drawingScreen
  const urlProjectId = /^\/projects\/([^/]+)/.exec(pathname)?.[1] ?? ''
  const wide = useMedia('(min-width: 1200px)')
  const narrow = useMedia('(max-width: 899px)')
  const [closed, setClosed] = useState(() => localStorage.getItem(CLOSED_KEY) === '1')
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLDialogElement>(null)

  // The presentation stage gives the editor's canvas the whole window.
  const stage = Boolean(editor) && new URLSearchParams(search).get('present') === '1'
  const docked = !editor && wide && !closed
  const drawn = !docked && !stage && open

  useEffect(() => {
    if (urlProjectId) localStorage.setItem(PROJECT_KEY, urlProjectId)
  }, [urlProjectId])

  useEffect(() => setOpen(false), [pathname])

  // A modal dialog keeps the keyboard inside the menu, makes the screen behind it inert and closes on Escape.
  useEffect(() => {
    if (drawn && !drawer.current?.open) drawer.current?.showModal()
  }, [drawn])

  // Where the menu has its own theme and language choices, the floating ones are not drawn. The flow editor keeps them.
  useEffect(() => {
    if (flow) return
    document.documentElement.dataset.shellMenu = 'true'
    return () => { delete document.documentElement.dataset.shellMenu }
  }, [flow])

  function closeDrawer() {
    setOpen(false)
    opener.current?.focus()
  }

  function setDockClosed(next: boolean) {
    setClosed(next)
    setOpen(false)
    localStorage.setItem(CLOSED_KEY, next ? '1' : '0')
  }

  const menu = (
    <>
      <div className="shell-brand">
        <span>FlowMat</span>
        {wide && !editor && (
          <button type="button" className="shell-button" onClick={() => setDockClosed(docked)}>
            {docked ? t('Hide menu') : t('Keep menu open')}
          </button>
        )}
        {!docked && <button type="button" className="shell-button" onClick={closeDrawer}>{t('Close menu')}</button>}
      </div>
      <MainMenu urlProjectId={urlProjectId} onGo={() => setOpen(false)} />
    </>
  )

  return (
    <div className={`app-shell${editor ? ' app-shell--editor' : ''}${narrow ? ' app-shell--narrow' : ''}`}>
      {docked && <aside className="shell-side">{menu}</aside>}
      {!docked && !stage && (
        <div className="shell-strip">
          <button ref={opener} type="button" className="shell-button" aria-expanded={open} aria-label={t('Open menu')}
            onClick={() => setOpen(true)}>
            <span aria-hidden="true">☰</span>
          </button>
        </div>
      )}
      {drawn && (
        <dialog
          ref={drawer}
          className="shell-side shell-side--drawer"
          aria-label={t('Menu')}
          onClose={closeDrawer}
          // A press on the dialog itself, not on anything in it, is a press on the dimmed screen beside the menu.
          onPointerDown={(event) => {
            const box = event.currentTarget.getBoundingClientRect()
            if (event.target === event.currentTarget && event.clientX > box.right) closeDrawer()
          }}
        >
          {menu}
        </dialog>
      )}
      <div className="shell-page">
        <MovedNotice projectId={urlProjectId} pathname={pathname} />
        {/* Another project is another screen: nothing typed or selected for the old one carries over. */}
        <Fragment key={urlProjectId}>
          <Outlet />
        </Fragment>
      </div>
    </div>
  )
}
