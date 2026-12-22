import React, { useEffect, useRef, useState } from 'react'
import BoardPage from './pages/BoardPage'
import LandingPage from './pages/LandingPage'
import DashboardPage from './pages/DashboardPage'
import BoardsPage from './pages/BoardsPage'
import StarredPage from './pages/StarredPage'
import TeamsPage from './pages/TeamsPage'
import LoginModal from './components/LoginModal'
import ThemeToggle from './components/ui/ThemeToggle'
import InvitationScreen from './components/invites/InvitationScreen'
import WaitingScreen from './components/invites/WaitingScreen'
import { getStoredUser, storeUser, signOut as clearSession, consumeOauthCallback } from './api/authApi'
import { getProfile, withProfile } from './api/profileApi'
import { ProfileContext } from './context/profileContext'
import { rememberVisit, getCachedWorkspaces, clearCachedWorkspaces, getDashboard } from './api/dashboardApi'
import { setSessionEndedHandler, readToken } from './api/client'
import { disconnectSocket } from './api/socket'
import { readUrlIntent, boardPath, savePendingBoard, takePendingBoard, readPendingInvite, clearPendingInvite } from './api/urlIntent'

/** Where a board's Back control returns you, named for where you came from. */
const BACK_LABEL = {
  boards: 'Back to boards',
  starred: 'Back to starred',
  teams: 'Back to teams',
  dashboard: 'Back to dashboard',
}

/** Signed-in pages the rail can switch between while no board is open. */
const PAGES = ['dashboard', 'boards', 'starred', 'teams']

/**
 * Rail entries that are sections of the dashboard rather than pages of
 * their own. Clicked from another page they have to open the dashboard
 * first, which then scrolls to them. The guide
 * ("How it works") starts on the dashboard the same way.
 */
const DASHBOARD_SECTIONS = ['graph', 'workspaces', 'guide']

const SESSION_ENDED_NOTICE = 'Your session ended. Please sign in again.'
const BOARD_LOAD_FAILED_NOTICE = 'Could not load that board. Please try again.'
const INVITE_BANNER = 'Sign in to accept your invitation'
const BOARD_NOT_FOUND_NOTICE = 'That board could not be found, or you do not have access to it.'

/** Finds the workspace holding a board, in a list of normalised workspaces. */
function workspaceWithBoard(workspaces, boardId) {
  return (workspaces || []).find(ws => ws.boards?.some(b => b.boardId === boardId)) || null
}

/** Swaps the address bar without adding a history entry. */
function replaceUrl(path) {
  if (window.location.pathname !== path) window.history.replaceState({}, '', path)
}

const css = {
  noticeClose: {
    marginLeft: 12,
    background: 'none',
    border: 'none',
    cursor: 'pointer',
    color: 'inherit',
    fontSize: 16,
  },
  notice: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    margin: '12px 16px 0',
    padding: '10px 14px',
    borderRadius: 8,
    border: '1px solid var(--line-strong)',
    background: 'var(--bg-surface)',
    color: 'var(--text-1)',
    fontSize: 14,
  },
  app: {
    height: '100vh',
    display: 'flex',
    flexDirection: 'column',
    background: 'var(--bg-app)',
    overflow: 'hidden',
  },
  main: {
    flex: 1,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
  },
}

export default function App() {
  // Which signed-in page is showing while no board is open.
  const [view, setView] = useState('dashboard')
  // A team the dashboard asked the Teams page to open.
  const [pendingTeamKey, setPendingTeamKey] = useState(null)
  // null → dashboard (when signed in) or landing page
  const [activeBoardId, setActiveBoardId] = useState(null)
  const [activeBoardName, setActiveBoardName] = useState(null)
  const [activeWorkspace, setActiveWorkspace] = useState(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const [user, setUser] = useState(null)
  // Set when the rail asked for a dashboard section from another page;
  // the dashboard scrolls there once, then clears it.
  const [pendingSection, setPendingSection] = useState(null)
  // True from a fresh sign-in until the dashboard has played its greeting,
  // so the animation runs on login and not every time you return to it.
  const [isWelcomePending, setIsWelcomePending] = useState(false)
  // A short message shown above the landing page or dashboard (session ended,
  // deep-linked board missing). Cleared by the next sign-in.
  const [notice, setNotice] = useState(null)
  // The invitation flow once signed in: {phase:'invitation', token} or
  // {phase:'waiting', teamId, teamName, boardId}. Takes priority over everything else.
  const [invite, setInvite] = useState(null)
  // Forces a render once startup has stored an invite from the URL, so the sign-in banner shows.
  const [, setIntentRead] = useState(false)

  // Refs let the long-lived listeners below see current state without
  // being re-registered on every render.
  const userRef = useRef(null)
  userRef.current = user
  // The URL is read once; in StrictMode the effect runs twice and an invite
  // has already been stripped from the address bar by the second run.
  const startupIntentRef = useRef(null)
  // The board to open at startup, resolved once for the same StrictMode reason.
  const startupBoardRef = useRef(null)
  // Lets a slow deep-link lookup be ignored once a newer navigation happened.
  const navSeqRef = useRef(0)
  // The current sign-in, so a profile answer for an earlier one is dropped.
  const sessionRef = useRef(null)

  /**
   * Marks the sign-in as over at once. Waiting for the next render would let
   * an answer arriving in between write the user back.
   */
  const endSession = () => {
    if (sessionRef.current) sessionRef.current.live = false
    userRef.current = null
  }

  /** Clears every open-board piece of state. */
  const resetBoardState = () => {
    setActiveBoardId(null)
    setActiveBoardName(null)
    setActiveWorkspace(null)
  }

  /**
   * Opens a board known only by id (deep link, back/forward). The workspace
   * comes from the cached dashboard load, or a fresh one when nothing is
   * cached yet. When the board is not among the user's workspaces the
   * address is reset to "/" and a notice is shown (a different one when the
   * load itself failed).
   */
  const openBoardById = async (boardId) => {
    const seq = ++navSeqRef.current
    let workspace = workspaceWithBoard(getCachedWorkspaces(), boardId)
    // A failed load says nothing about the board, so it gets its own message.
    let loadFailed = false
    if (!workspace) {
      try {
        const { workspaces } = await getDashboard()
        workspace = workspaceWithBoard(workspaces, boardId)
      } catch {
        loadFailed = true
      }
    }
    if (seq !== navSeqRef.current) return
    if (workspace) {
      openBoard(boardId, workspace, undefined, { push: false })
    } else {
      resetBoardState()
      replaceUrl('/')
      setNotice({ kind: 'status', text: loadFailed ? BOARD_LOAD_FAILED_NOTICE : BOARD_NOT_FOUND_NOTICE })
    }
  }

  useEffect(() => {
    if (!startupIntentRef.current) startupIntentRef.current = readUrlIntent()
    const intent = startupIntentRef.current
    if (intent.type === 'invite') setIntentRead(true)

    const oauthUser = consumeOauthCallback()
    const current = oauthUser || getStoredUser()
    setUser(current)
    if (oauthUser) setIsWelcomePending(true)

    // A link opened while signed out is parked in sessionStorage, because a
    // Google sign-in leaves the page entirely and comes back to "/".
    if (intent.type === 'board' && !current) savePendingBoard(intent.boardId)
    // An invite beats a board deep link.
    const pendingInvite = current ? readPendingInvite() : null
    if (pendingInvite) {
      takePendingBoard()
      setInvite({ phase: 'invitation', token: pendingInvite })
      return
    }
    if (current && !startupBoardRef.current) {
      const parked = takePendingBoard()
      startupBoardRef.current = intent.type === 'board' ? intent.boardId : parked
    }
    if (current && startupBoardRef.current) openBoardById(startupBoardRef.current)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /** Merges the server's profile into the signed-in user and stores it. */
  const applyProfile = (profile) => {
    const current = userRef.current
    const next = withProfile(current, profile)
    if (next === current) return
    userRef.current = next
    setUser(next)
    storeUser(next)
  }

  /**
   * localStorage is shared between tabs: signing in or out in another one
   * changes the token requests are sent with. Both read null when storage is
   * blocked, which counts as unchanged.
   */
  const isSameSignIn = session => session.live && readToken() === session.token

  /** The server's name and picture. On failure the name already shown stays. */
  const loadProfile = (session) => {
    if (!session || session.loading || !isSameSignIn(session)) return
    session.loading = true
    getProfile()
      // An edit saved while this was on its way is newer than its answer.
      .then(profile => { if (isSameSignIn(session) && !session.edited) applyProfile(profile) })
      // An older server answers 404.
      .catch(() => {})
      .finally(() => { session.loading = false })
  }

  // Loaded after sign-in and at startup.
  const sessionKey = user ? user.email ?? '' : null
  useEffect(() => {
    if (sessionKey === null) return undefined
    const session = { live: true, edited: false, loading: false, token: readToken() }
    sessionRef.current = session
    loadProfile(session)
    return () => { session.live = false }
  }, [sessionKey]) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Call when a save starts. `canSend` says whether a request would still go
   * out as this user; hand `apply` each profile the server answers with.
   */
  const startProfileSave = () => {
    const session = sessionRef.current
    return {
      canSend: () => Boolean(session) && readToken() === session.token,
      apply: (profile) => {
        if (!session || !isSameSignIn(session)) return
        session.edited = true
        applyProfile(profile)
      },
    }
  }

  // A 401 from the API or an auth rejection on the socket both mean the token
  // is no good: drop the session and say why, rather than leave a dead UI.
  useEffect(() => {
    setSessionEndedHandler(() => {
      const hadSession = Boolean(userRef.current)
      endSession()
      clearSession()
      disconnectSocket()
      navSeqRef.current++
      takePendingBoard()
      clearCachedWorkspaces()
      // The pending invite token is deliberately kept so it can be used after signing back in.
      setInvite(null)
      setUser(null)
      setView('dashboard')
      resetBoardState()
      replaceUrl('/')
      if (hadSession) setNotice({ kind: 'alert', text: SESSION_ENDED_NOTICE })
    })
    return () => setSessionEndedHandler(null)
  }, [])

  // Back/forward moves between a board and "/" without a router.
  useEffect(() => {
    const onPopState = () => {
      if (!userRef.current) return
      const intent = readUrlIntent()
      if (intent.type === 'board') {
        openBoardById(intent.boardId)
      } else {
        navSeqRef.current++
        resetBoardState()
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Opens a board and records the visit so the dashboard's
   * "Recent boards" panel has something to list.
   */
  const openBoard = (id, workspace, boardName, { push = true } = {}) => {
    const parsed = parseInt(id, 10)
    if (isNaN(parsed) || parsed <= 0) return
    const board = workspace?.boards?.find(b => b.boardId === parsed)
    const name = boardName || board?.name || `Board ${parsed}`
    setNotice(null)
    setActiveBoardId(parsed)
    setActiveBoardName(name)
    setActiveWorkspace(workspace || null)
    if (push && window.location.pathname !== boardPath(parsed)) {
      window.history.pushState({ boardId: parsed }, '', boardPath(parsed))
    }
    rememberVisit({ boardId: parsed, name, workspaceName: workspace?.name })
  }

  const backToDashboard = () => {
    navSeqRef.current++
    resetBoardState()
    if (window.location.pathname !== '/') window.history.pushState({}, '', '/')
  }

  /**
   * Sidebar navigation between the signed-in pages.
   *
   * The sidebar is on the board page too, so going anywhere closes an
   * open board first. A dashboard section asked for from elsewhere opens
   * the dashboard and is handed on for it to scroll to. Anything the
   * sidebar offers that has no page yet is left to the page itself,
   * which says so rather than silently doing nothing.
   */
  const navigate = (id) => {
    setPendingTeamKey(null)
    if (PAGES.includes(id) || DASHBOARD_SECTIONS.includes(id)) backToDashboard()
    if (PAGES.includes(id)) {
      setPendingSection(null)
      setView(id)
      return
    }
    if (DASHBOARD_SECTIONS.includes(id)) {
      setPendingSection(id)
      setView('dashboard')
    }
  }

  const handleLogin = (signedInUser) => {
    setUser(signedInUser)
    setIsWelcomePending(true)
    setLoginOpen(false)
    setNotice(null)
    const inviteToken = readPendingInvite()
    if (inviteToken) {
      takePendingBoard()
      replaceUrl('/')
      setInvite({ phase: 'invitation', token: inviteToken })
      return
    }
    const boardId = takePendingBoard()
    if (boardId) {
      // Listeners read userRef, which only catches up on the next render.
      userRef.current = signedInUser
      openBoardById(boardId)
    } else {
      replaceUrl('/')
    }
  }

  const signOut = () => {
    endSession()
    clearPendingInvite()
    setInvite(null)
    clearSession()
    disconnectSocket()
    clearCachedWorkspaces()
    navSeqRef.current++
    setUser(null)
    setView('dashboard')
    resetBoardState()
    // A signed-out visitor should not sit on a board address.
    replaceUrl('/')
  }

  /** Refreshes the dashboard so the new team shows, then opens the board. */
  const openInvitedBoard = async (boardId) => {
    if (boardId == null) { setInvite(null); return }
    // The invite screen stays up, saying so, until the board is ready to open.
    setInvite({ phase: 'opening' })
    const seq = ++navSeqRef.current
    let workspace = null
    try {
      workspace = workspaceWithBoard((await getDashboard()).workspaces, boardId)
    } catch { /* openBoardById below reports a failed load */ }
    // Signing out or any other navigation while loading wins over this.
    if (seq !== navSeqRef.current) return
    setInvite(null)
    if (workspace) openBoard(boardId, workspace)
    else openBoardById(boardId)
  }

  /** Leaves the invitation for the dashboard. */
  const leaveInvite = () => {
    setInvite(null)
    setView('dashboard')
  }

  /** Signs out but keeps the pending invite, so the next sign-in returns to it. */
  const useDifferentAccount = () => {
    endSession()
    clearSession()
    disconnectSocket()
    clearCachedWorkspaces()
    navSeqRef.current++
    setInvite(null)
    setUser(null)
    setView('dashboard')
    resetBoardState()
    replaceUrl('/')
  }

  const noticeBanner = notice && (
    // An alert is announced when it appears; a late-inserted status often is
    // not. The session ending is the one message that must be heard.
    <div role={notice.kind} style={css.notice}>
      <span>{notice.text}</span>
      <button type="button" style={css.noticeClose} aria-label="Dismiss notice" onClick={() => setNotice(null)}>
        ×
      </button>
    </div>
  )

  return (
    <ProfileContext.Provider value={{ user, onSignOut: signOut, startProfileSave, reloadProfile: () => loadProfile(sessionRef.current) }}>
      {renderScreen()}
    </ProfileContext.Provider>
  )

  function renderScreen() {
    // ── Invitation ──
    if (user && invite) {
      return (
        <div style={css.app}>
          <main style={{ ...css.main, overflow: 'auto' }}>
            <ThemeToggle className="inv-theme" />
            {invite.phase === 'opening' ? (
              <div className="inv-screen">
                <section className="inv-card" aria-busy="true" aria-label="Opening board">
                  <h1>Opening board…</h1>
                </section>
              </div>
            ) : invite.phase === 'waiting' ? (
              <WaitingScreen
                teamId={invite.teamId}
                teamName={invite.teamName}
                boardId={invite.boardId}
                onJoined={openInvitedBoard}
                onDashboard={leaveInvite}
              />
            ) : (
              <InvitationScreen
                token={invite.token}
                user={user}
                onOpenBoard={openInvitedBoard}
                onWaiting={info => setInvite({ phase: 'waiting', ...info })}
                onDashboard={leaveInvite}
                onUseDifferentAccount={useDifferentAccount}
              />
            )}
          </main>
        </div>
      )
    }

    // ── Board view ──
    // BoardPage renders inside the same sidebar shell as every other page,
    // so a board can be switched for another straight from the sidebar.
    if (user && activeBoardId) {
      return (
        <div style={css.app}>
          <main style={css.main}>
            <BoardPage
              boardId={activeBoardId}
              boardName={activeBoardName}
              workspace={activeWorkspace}
              user={user}
              onBack={backToDashboard}
              backLabel={BACK_LABEL[view] ?? 'Back to dashboard'}
              onOpenBoard={openBoard}
              onNavigate={navigate}
            />
          </main>
        </div>
      )
    }

    // ── Boards library ──
    if (user && view === 'boards') {
      return (
        <div style={css.app}>
          <main style={css.main}>
            <BoardsPage
              onOpenBoard={(id, workspace, boardName) => openBoard(id, workspace, boardName)}
              onNavigate={navigate}
            />
          </main>
        </div>
      )
    }

    // ── Starred boards ──
    if (user && view === 'starred') {
      return (
        <div style={css.app}>
          <main style={css.main}>
            <StarredPage
              onOpenBoard={(id, workspace, boardName) => openBoard(id, workspace, boardName)}
              onNavigate={navigate}
            />
          </main>
        </div>
      )
    }

    // ── Teams library ──
    if (user && view === 'teams') {
      return (
        <div style={css.app}>
          <main style={css.main}>
            <TeamsPage
              user={user}
              onNavigate={navigate}
              onOpenBoard={openBoard}
              initialTeamKey={pendingTeamKey}
              onTeamShown={() => setPendingTeamKey(null)}
            />
          </main>
        </div>
      )
    }

    // ── Dashboard ──
    if (user) {
      return (
        <div style={css.app}>
          <main style={css.main}>
            {noticeBanner}
            <DashboardPage
              user={user}
              onOpenBoard={(id, workspace) => openBoard(id, workspace)}
              onOpenTeam={team => {
                setPendingTeamKey(`${team.workspaceId}-${team.id}`)
                setView('teams')
              }}
              onNavigate={navigate}
              initialSection={pendingSection}
              onSectionShown={() => setPendingSection(null)}
              animateGreeting={isWelcomePending}
              onGreeted={() => setIsWelcomePending(false)}
            />
          </main>
        </div>
      )
    }

    // ── Signed out ──
    const hasPendingInvite = readPendingInvite() !== null
    return (
      <div style={css.app}>
        <main style={{ ...css.main, overflow: 'auto' }}>
          {noticeBanner}
          {/* Not a live region: the sign-in dialog announces the same words, once. */}
          {hasPendingInvite && <div className="inv-banner">{INVITE_BANNER}</div>}
          <LandingPage onOpenBoard={() => setLoginOpen(true)} onLogin={() => setLoginOpen(true)} />
        </main>
        {loginOpen && (
          <LoginModal
            onClose={() => setLoginOpen(false)}
            onLogin={handleLogin}
            notice={hasPendingInvite ? INVITE_BANNER : null}
          />
        )}
      </div>
    )
  }
}
