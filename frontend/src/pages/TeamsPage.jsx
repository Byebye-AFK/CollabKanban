import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AppShell from '../components/shell/AppShell'
import PageHeader from '../components/shell/PageHeader'
import GooeyInput from '../components/ui/GooeyInput'
import { WarnIcon, PlusIcon } from '../components/shell/icons'
import LibraryToolbar from '../components/library/LibraryToolbar'
import LibraryGrid from '../components/library/LibraryGrid'
import LibraryGridSkeleton from '../components/library/LibraryGridSkeleton'
import TeamCard from '../components/teams/TeamCard'
import AddTeamMembersModal from '../components/teams/AddTeamMembersModal'
import CreateTeamModal from '../components/teams/CreateTeamModal'
import TeamMembersModal from '../components/teams/TeamMembersModal'
import DeleteTeamModal from '../components/teams/DeleteTeamModal'
import RequestsInbox from '../components/invites/RequestsInbox'
import { getDashboard } from '../api/dashboardApi'
import {
  flattenTeams,
  filterTeams,
  sortTeams,
  largestTeam,
  addTeamMembers,
  teamHomes,
  createTeam,
  changeMemberRole,
  removeTeamMember,
  deleteTeam,
  SORTS,
} from '../api/teamsApi'
import { REASONS } from '../api/capabilities'
import { useRailNavigate } from '../hooks/useRailNavigate'
import '../styles/library.css'

/**
 * TeamsPage — every team the user can reach, on one page.
 *
 * Teams arrive inside GET /workspace/mine, so this reuses
 * getDashboard() rather than asking the server separately, and shares
 * the Boards page's list, toolbar and row shell.
 *
 * Workspace managers can create and delete teams; Team Leaders (and
 * managers) can add people from the workspace, change roles and remove
 * people. Everything is gated on the server's capability flags, and a
 * control you may not use stays visible with its reason.
 */
const NOTICE_MS = 2600

function addedNotice(count, teamName) {
  return `Added ${count} member${count === 1 ? '' : 's'} to ${teamName}`
}

export default function TeamsPage({ user, onNavigate, onOpenBoard, onSignOut, initialTeamKey = null, onTeamShown }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const [view, setView] = useState('grouped')
  const [sort, setSort] = useState('name')
  const [addingTo, setAddingTo] = useState(null)
  const [isCreating, setIsCreating] = useState(false)
  const [notice, setNotice] = useState(null)
  // Teams are re-found by id after every reload, so the dialogs always
  // show what the server last said rather than a stale copy.
  // The home page can ask for one team; its dialog opens once teams load.
  const [managingKey, setManagingKey] = useState(initialTeamKey)
  useEffect(() => { if (initialTeamKey) onTeamShown?.() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [deletingKey, setDeletingKey] = useState(null)
  const [reviewingKey, setReviewingKey] = useState(null)

  const aliveRef = useRef(true)
  const loadedRef = useRef(false)

  // A failed reload after the page has data (say, right after a
  // successful change) keeps what is on screen and says so; only a
  // failed first load replaces the page with the error state.
  const load = useCallback(() => (
    getDashboard()
      .then(d => { if (aliveRef.current) { loadedRef.current = true; setData(d); setLoading(false) } })
      .catch(() => {
        if (!aliveRef.current) return
        if (loadedRef.current) setNotice('Your change was saved, but the list could not be refreshed. Reload to see it.')
        else setFailed(true)
        setLoading(false)
      })
  ), [])

  useEffect(() => {
    aliveRef.current = true
    load()
    return () => { aliveRef.current = false }
  }, [load])

  useEffect(() => {
    if (!notice) return
    const t = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(t)
  }, [notice])

  const handleAddMembers = async (userIds, role) => {
    const team = addingTo
    const result = await addTeamMembers(team.id, userIds, role)
    if (result.added.length > 0) {
      setNotice(addedNotice(result.added.length, team.name))
      load()
    }
    return result
  }

  const homes = useMemo(() => (data ? teamHomes(data.workspaces) : []), [data])

  const handleCreateTeam = async ({ name, workspaceId }) => {
    await createTeam({ name, workspaceId })
    const home = homes.find(w => w.workspaceId === workspaceId)
    setNotice(`Created ${name} in ${home?.name ?? 'the workspace'}`)
    load()
  }

  const allTeams = useMemo(() => (data ? flattenTeams(data.workspaces) : []), [data])

  const teamByKey = useCallback(
    key => (key ? allTeams.find(t => `${t.workspaceId}-${t.id}` === key) ?? null : null),
    [allTeams],
  )
  const managing = teamByKey(managingKey)
  const deleting = teamByKey(deletingKey)
  const reviewing = teamByKey(reviewingKey)
  // Only id and name are used; a stable value keeps the inbox from reloading on every render.
  const reviewingTeams = useMemo(
    () => (reviewingKey ? [{ id: reviewing?.id, name: reviewing?.name }] : []),
    [reviewingKey, reviewing?.id, reviewing?.name],
  )

  const handleChangeRole = async (userId, role) => {
    await changeMemberRole(managing.id, userId, role)
    await load()
  }

  const handleRemove = async (userId, { leaving = false } = {}) => {
    const team = managing
    await removeTeamMember(team.id, userId)
    setNotice(leaving ? `You left ${team.name}` : `Removed someone from ${team.name}`)
    await load()
  }

  const handleDeleteTeam = async () => {
    const team = deleting
    await deleteTeam(team.id, team.name)
    setNotice(`Deleted ${team.name}`)
    setManagingKey(null)
    await load()
  }

  const visible = useMemo(
    () => sortTeams(filterTeams(allTeams, query), sort),
    [allTeams, query, sort],
  )

  // Scaled against everything the user has, not just what is on screen,
  // so the bars do not rescale as you type into the search.
  const largest = useMemo(() => largestTeam(allTeams), [allTeams])

  const { navigate, toast } = useRailNavigate('teams', onNavigate)

  return (
    <AppShell
      active="teams"
      user={user}
      workspaces={data?.workspaces}
      onNavigate={navigate}
      onOpenBoard={onOpenBoard}
      onSignOut={onSignOut}
    >
      <PageHeader
        crumbs={['Teams']}
      >
        <GooeyInput
          value={query}
          onChange={setQuery}
          placeholder="Search teams and workspaces…"
          label="Search teams"
          hotkey
        />
      </PageHeader>

      {failed ? (
        <div className="ui-state">
          <span className="ui-state-icon is-warn"><WarnIcon size={18} /></span>
          <span className="ui-state-title">Couldn't load your teams.</span>
        </div>
      ) : (
        <>
          <LibraryToolbar
            title="All teams"
            noun="team"
            flatLabel="All teams"
            count={visible.length}
            total={allTeams.length}
            sorts={SORTS}
            sort={sort}
            onSortChange={setSort}
            view={view}
            onViewChange={setView}
          >
            {homes.length > 0 ? (
              <button className="ui-btn is-primary" onClick={() => setIsCreating(true)}>
                <PlusIcon size={12} />
                New team
              </button>
            ) : !loading && (
              <>
                <button
                  type="button"
                  className="ui-btn is-primary"
                  disabled
                  title={REASONS.createTeam}
                  aria-describedby="new-team-reason"
                >
                  <PlusIcon size={12} />
                  New team
                </button>
                <span id="new-team-reason" className="sr-only">{REASONS.createTeam}</span>
              </>
            )}
          </LibraryToolbar>

          <div className="app-scroll">

            {loading && <LibraryGridSkeleton />}

            {!loading && allTeams.length === 0 && (
              <div className="ui-empty">
                {homes.length > 0
                  ? 'No teams yet. Use New team to create one.'
                  : 'No teams yet. A workspace manager can create one.'}
              </div>
            )}

            {!loading && allTeams.length > 0 && visible.length === 0 && (
              <div className="ui-empty">No teams match “{query.trim()}”.</div>
            )}

            {!loading && visible.length > 0 && (
              // Re-keying on the arrangement restages the cascade, so
              // switching views reads as the list rebuilding itself.
              <LibraryGrid
                key={`${view}-${sort}`}
                items={visible}
                view={view}
                noun="team"
                getKey={team => `${team.workspaceId}-${team.id}`}
                renderItem={(team, index, key) => (
                  <TeamCard
                    key={key}
                    team={team}
                    index={index}
                    largest={largest}
                    onAddMembers={setAddingTo}
                    onManage={() => setManagingKey(key)}
                    onReviewRequests={() => setReviewingKey(key)}
                  />
                )}
              />
            )}
          </div>
        </>
      )}

      {addingTo && (
        <AddTeamMembersModal
          team={addingTo}
          onSubmit={handleAddMembers}
          onClose={() => setAddingTo(null)}
        />
      )}

      {managing && (
        <TeamMembersModal
          team={managing}
          selfEmail={user?.email}
          onChangeRole={handleChangeRole}
          onRemove={handleRemove}
          onDeleteTeam={team => setDeletingKey(`${team.workspaceId}-${team.id}`)}
          onClose={() => setManagingKey(null)}
        />
      )}

      {deleting && (
        <DeleteTeamModal
          team={deleting}
          onConfirm={handleDeleteTeam}
          onClose={() => setDeletingKey(null)}
        />
      )}

      {reviewing && (
        <RequestsInbox
          teams={reviewingTeams}
          onClose={() => setReviewingKey(null)}
          onChanged={load}
        />
      )}

      {isCreating && (
        <CreateTeamModal
          workspaces={homes}
          onSubmit={handleCreateTeam}
          onClose={() => setIsCreating(false)}
        />
      )}

      {(notice || toast) && <div className="ui-toast" role="status">{notice || toast}</div>}
    </AppShell>
  )
}
