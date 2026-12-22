import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AppShell from '../components/shell/AppShell'
import PageHeader from '../components/shell/PageHeader'
import GooeyInput from '../components/ui/GooeyInput'
import EncryptedText from '../components/ui/EncryptedText'
import { useDecryptTree } from '../hooks/useDecryptTree'
import { BoardIcon, Chevron, WarnIcon } from '../components/shell/icons'
import Modal from '../components/ui/Modal'
import RecentPanels from '../components/dashboard/RecentPanels'
import GuideTour from '../components/onboarding/GuideTour'
import { homeSteps } from '../components/onboarding/steps'
import StatCards from '../components/dashboard/StatCards'
import GraphView from '../components/dashboard/GraphView'
import MyRequests from '../components/invites/MyRequests'
import WorkspaceList from '../components/dashboard/WorkspaceList'
import CreateWorkspaceModal from '../components/dashboard/CreateWorkspaceModal'
import useScrollSpy from '../hooks/useScrollSpy'
import { useGuide } from '../hooks/useGuide'
import { setGuideSeen } from '../api/guideApi'
import { createTeam } from '../api/teamsApi'
import { canDeleteWorkspace } from '../api/capabilities'
import { accessSummary } from '../api/roleLabels'
import { getDashboard, createWorkspace, deleteWorkspace, forgetWorkspace, forgetVisit, workspaceStats } from '../api/dashboardApi'
import { boardProgress } from '../api/boardsApi'
import './DashboardPage.css'

/**
 * DashboardPage — the signed-in home.
 *
 * A greeting, a few numbers, recent boards and teams, the org graph and the workspace table, in
 * one calm column. The sidebar's Graph view and Workspaces entries are
 * sections of this page: clicking one scrolls here, and the sidebar
 * highlight follows whichever section is on screen.
 */
const SECTION_LABEL = {
  dashboard: 'Overview',
  graph: 'Graph',
  workspaces: 'Workspaces',
}

/** Sidebar destinations that are their own page rather than a section here. */
const OTHER_PAGES = ['boards', 'starred', 'teams']

/** Breathing room left above a section once it is scrolled to. */
const SECTION_SCROLL_GAP = 12

/** How long a toast lingers before dismissing itself. */
const TOAST_MS = 2200

function greeting(date = new Date()) {
  const h = date.getHours()
  if (h < 12) return 'Good morning'
  if (h < 18) return 'Good afternoon'
  return 'Good evening'
}

export default function DashboardPage({
  user,
  onOpenBoard,
  onOpenTeam,
  onNavigate,
  onSignOut,
  initialSection = null,
  onSectionShown,
  animateGreeting = false,
  onGreeted,
}) {
  // Decided once at mount: the parent clears its flag right after, and the
  // animation must not be cut short by that.
  const [shouldAnimateGreeting] = useState(animateGreeting)
  useEffect(() => { if (shouldAnimateGreeting) onGreeted?.() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [toast, setToast] = useState(null)
  const [openWs, setOpenWs] = useState(null)
  const [deletingWorkspace, setDeletingWorkspace] = useState(false)
  const [creatingWorkspace, setCreatingWorkspace] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const guide = useGuide('home', user, !loading && !!data)

  const statsRef = useRef(null)
  const graphRef = useRef(null)
  const listRef = useRef(null)
  const scrollRef = useRef(null)

  // The sidebar highlight follows the scroll position rather than the
  // last click, so it always names the section actually on screen.
  const sections = useMemo(() => [
    { id: 'dashboard', ref: statsRef },
    { id: 'graph', ref: graphRef },
    { id: 'workspaces', ref: listRef },
  ], [])
  const nav = useScrollSpy(scrollRef, sections, !loading && !!data)
  // On a fresh login the whole page decrypts, not just the greeting.
  useDecryptTree(scrollRef, shouldAnimateGreeting && !loading && !!data)

  const aliveRef = useRef(true)
  const load = useCallback(() => {
    setLoading(true)
    setLoadError(null)
    return getDashboard()
      .then(d => { if (aliveRef.current) { setData(d); setLoading(false) } })
      .catch(err => {
        if (aliveRef.current) { setLoadError(err?.message || null); setLoading(false) }
      })
  }, [])

  useEffect(() => {
    aliveRef.current = true
    load()
    return () => { aliveRef.current = false }
  }, [load])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), TOAST_MS)
    return () => clearTimeout(t)
  }, [toast])

  /**
   * Scrolls a section into view inside the content column only.
   *
   * `scrollIntoView` would walk up and scroll every scrollable ancestor,
   * shunting the sidebar off-screen. Measuring against the scroll
   * container keeps the rest of the shell in place.
   */
  const scrollToSection = (target) => {
    const container = scrollRef.current
    if (!container) return
    if (!target) {
      container.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const offset =
      target.getBoundingClientRect().top - container.getBoundingClientRect().top
    const top = Math.max(container.scrollTop + offset - SECTION_SCROLL_GAP, 0)
    container.scrollTo({ top, behavior: 'smooth' })
  }

  /** "How it works": the home part now, and the board part at the next board. */
  const replayGuide = () => {
    setGuideSeen(user, 'board', false)
    guide.open()
  }

  /**
   * A section the sidebar asked for from another page.
   *
   * It can only be scrolled to once the loaded markup is mounted, so this
   * waits for the data, then tells App it has been honoured — otherwise
   * every later visit to the dashboard would jump to the same section.
   */
  useEffect(() => {
    if (!initialSection || loading || !data) return
    if (initialSection === 'guide') {
      replayGuide()
      onSectionShown?.()
      return
    }
    const targets = { graph: graphRef, workspaces: listRef }
    scrollToSection(targets[initialSection]?.current ?? null)
    onSectionShown?.()
  }, [initialSection, loading, data])

  const navigate = (id) => {
    // No highlight is set here — scrolling drives it, so the sidebar and
    // the content can never disagree about where you are.
    if (id === 'graph') return scrollToSection(graphRef.current)
    if (id === 'workspaces') return scrollToSection(listRef.current)
    if (id === 'dashboard') return scrollToSection(null)
    if (id === 'guide') return replayGuide()
    if (OTHER_PAGES.includes(id)) return onNavigate?.(id)
    setToast(`${id[0].toUpperCase() + id.slice(1)} is coming next`)
  }

  const openWorkspace = useCallback((ws) => setOpenWs(ws), [])
  const closeWorkspace = useCallback(() => setOpenWs(null), [])

  const handleDeleteWorkspace = async (ws) => {
    if (!window.confirm(`Delete "${ws.name}" and everything in it? This removes its boards, columns, cards, teams and members.`)) {
      return
    }
    setDeletingWorkspace(true)
    try {
      await deleteWorkspace(ws.workspaceId)
      forgetWorkspace(ws.workspaceId)
      for (const board of ws.boards || []) forgetVisit(board.boardId)
      setData(prev => {
        if (!prev) return prev
        const workspaces = prev.workspaces.filter(w => w.workspaceId !== ws.workspaceId)
        return { ...prev, workspaces, stats: workspaceStats(workspaces) }
      })
      setOpenWs(null)
      setToast(`Deleted ${ws.name}`)
    } catch (err) {
      setToast(err.message || 'Could not delete the workspace')
    } finally {
      setDeletingWorkspace(false)
    }
  }

  const handleCreateWorkspace = async (name) => {
    const created = await createWorkspace(name)
    setData(prev => {
      const workspaces = [...(prev?.workspaces ?? []), created]
      return { ...prev, workspaces, stats: workspaceStats(workspaces) }
    })
    setToast(`Created ${created.name}`)
  }

  // The team is saved once createTeam resolves, so a failed refresh is only
  // reported; it must not look like the creation failed.
  const handleCreateTeam = async ({ name, workspaceId }) => {
    await createTeam({ name, workspaceId })
    try {
      const fresh = await getDashboard()
      if (!aliveRef.current) return
      setData(fresh)
      setToast(`Created ${name}`)
    } catch {
      if (aliveRef.current) setToast(`Created ${name}. Reload to see it.`)
    }
  }

  const workspaces = data?.workspaces ?? []

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return workspaces
    return workspaces.filter(w =>
      w.name.toLowerCase().includes(q) ||
      w.teams.some(t => t.name.toLowerCase().includes(q)) ||
      w.boards.some(b => b.name.toLowerCase().includes(q)),
    )
  }, [workspaces, query])

  const firstName = (user?.name || 'there').split(' ')[0]

  const body = (() => {
    if (loading) {
      return <div className="ui-state"><div className="ui-spinner" /><span>Loading your workspaces…</span></div>
    }
    if (!data) {
      return (
        <div className="ui-state">
          <span className="ui-state-icon is-warn"><WarnIcon size={18} /></span>
          <span className="ui-state-title">Couldn't load your dashboard.</span>
          {loadError && <span className="ui-state-desc">{loadError}</span>}
          <button className="ui-btn" onClick={load}>Try again</button>
        </div>
      )
    }
    return (
      <div className="app-scroll" ref={scrollRef}>
        <div className="app-content">
          <header className="ui-in">
            <h1 className="app-title" data-no-decrypt>
              <EncryptedText text={`${greeting()}, ${firstName}`} animate={shouldAnimateGreeting} />
            </h1>
            <p className="app-subtitle">Here's where your workspaces stand.</p>
          </header>

          <MyRequests />

          <div ref={statsRef} className="dsh-overview">
            <StatCards
              stats={data.stats}
              workspaces={workspaces}
              onOpenWorkspace={openWorkspace}
            />
            <RecentPanels
              workspaces={workspaces}
              onOpenBoard={onOpenBoard}
              onOpenTeam={onOpenTeam}
              onCreateTeam={handleCreateTeam}
            />
          </div>

          <div ref={graphRef}>
            <GraphView workspaces={filtered} userName={user?.name} onSelectWorkspace={openWorkspace} />
          </div>

          <div ref={listRef}>
            <WorkspaceList
              workspaces={filtered}
              onOpenWorkspace={openWorkspace}
              onCreateWorkspace={() => setCreatingWorkspace(true)}
            />
          </div>
        </div>
      </div>
    )
  })()

  return (
    <AppShell
      active={nav}
      user={user}
      workspaces={workspaces}
      onNavigate={navigate}
      onOpenBoard={onOpenBoard}
      onSignOut={onSignOut}
    >
      <PageHeader
        crumbs={['Dashboard', SECTION_LABEL[nav] || 'Overview']}
      >
        <GooeyInput
          value={query}
          onChange={setQuery}
          placeholder="Search workspaces, teams, boards…"
          label="Search"
          hotkey
        />
      </PageHeader>

      {body}

      {openWs && (
        <Modal
          title={openWs.name}
          kicker={`${openWs.teams.length} teams · ${openWs.members.length} members · your access: ${accessSummary(openWs).toLowerCase()}`}
          onClose={closeWorkspace}
          footer={canDeleteWorkspace(openWs) ? (
            <>
              <span className="ui-hint">Deletes every board, team and member.</span>
              <button
                type="button"
                className="ui-btn is-danger"
                onClick={() => handleDeleteWorkspace(openWs)}
                disabled={deletingWorkspace}
              >
                Delete workspace
              </button>
            </>
          ) : null}
        >
          <div className="dsh-boardlist">
            {openWs.boards.length === 0 && <div className="ui-empty">No boards in this workspace yet.</div>}
            {openWs.boards.map(b => {
              const progress = boardProgress(b)
              return (
                <button
                  key={b.boardId}
                  className="dsh-boardrow"
                  onClick={() => { closeWorkspace(); onOpenBoard?.(b.boardId, openWs) }}
                >
                  <BoardIcon size={15} />
                  <span className="dsh-boardname">{b.name}</span>
                  <span className="dsh-boardmeta">
                    {progress.known ? `${progress.done}/${progress.total} done` : ''}
                  </span>
                  <Chevron size={12} />
                </button>
              )
            })}
          </div>
        </Modal>
      )}

      {creatingWorkspace && (
        <CreateWorkspaceModal
          onSubmit={handleCreateWorkspace}
          onClose={() => setCreatingWorkspace(false)}
        />
      )}

      {guide.isOpen && (
        <GuideTour
          steps={homeSteps(workspaces)}
          doneLabel={workspaces.length === 0 ? 'Create a workspace' : 'Got it'}
          onClose={guide.close}
          onDone={workspaces.length === 0 ? () => setCreatingWorkspace(true) : undefined}
        />
      )}

      {toast && <div className="ui-toast" role="status">{toast}</div>}
    </AppShell>
  )
}
