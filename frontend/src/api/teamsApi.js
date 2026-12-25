// ── Teams ────────────────────────────────────────────────────
// Teams arrive inside GET /workspace/mine alongside boards, so the
// Teams page reuses getDashboard() rather than asking the server
// separately. Searching, sorting and grouping are shared with the
// Boards page and live in ./library.
//
// Per team the payload carries an id, a name, a member count and the
// members themselves (with their role); per workspace, the people who
// belong to it (normalised upstream to `{userId, name, email}`).
// Together those are enough to offer "add from this workspace" —
// POST /team/addMember takes one `{teamId, userId, role}` at a time.
// Who may do what comes from the server's flags (see ./capabilities).

import { filterBy, sortBy } from './library'
import { request } from './client'
import { canCreateTeam } from './capabilities'
import { DEFAULT_TEAM_ROLE } from './roleLabels'

/**
 * Flattens every workspace's teams into one list, each team carrying
 * the workspace context the card needs to stand on its own.
 *
 * @param {Array} workspaces normalised workspaces
 * @returns {Array} one entry per team
 */
export function flattenTeams(workspaces = []) {
  return workspaces.flatMap(workspace =>
    (workspace.teams || []).map(team => ({
      id: team.id,
      name: team.name,
      memberCount: team.memberCount ?? 0,
      members: team.members || [],
      workspace,
      workspaceId: workspace.workspaceId,
      workspaceName: workspace.name,
      workspacePeople: workspace.people || [],
      myRole: team.myRole ?? null,
      capabilities: team.capabilities || {},
      pendingRequests: team.pendingRequests ?? 0,
      isManager: workspace.isManager === true,
      me: workspace.me ?? null,
      workspaceCapabilities: workspace.capabilities || {},
    })),
  )
}

/**
 * The largest team in the list, used to scale the member meter so the
 * bars compare teams against each other rather than against a made-up
 * ceiling. Never zero, so it is always safe to divide by.
 */
export function largestTeam(teams = []) {
  return Math.max(1, ...teams.map(t => t.memberCount ?? 0))
}

export const SORTS = [
  { id: 'name', label: 'Name (A–Z)' },
  { id: 'members', label: 'Most members' },
  { id: 'workspace', label: 'Workspace' },
]

const COMPARATORS = {
  name: (a, b) => a.name.localeCompare(b.name),
  members: (a, b) => b.memberCount - a.memberCount || a.name.localeCompare(b.name),
  workspace: (a, b) =>
    a.workspaceName.localeCompare(b.workspaceName) || a.name.localeCompare(b.name),
}

/** Returns a new sorted array — the input is never reordered in place. */
export function sortTeams(teams = [], sortId = 'name') {
  return sortBy(teams, COMPARATORS, sortId, 'name')
}

/** Case-insensitive match across team name and workspace name. */
export function filterTeams(teams = [], query = '') {
  return filterBy(teams, query, ['name', 'workspaceName'])
}

// ── Membership ───────────────────────────────────────────────

/**
 * Workspace people who could join this team: not already on it, and
 * carrying a real id to submit. Sorted by name for scanning.
 */
export function availableMembers(team = {}) {
  const onTeam = new Set((team.members || []).map(m => m.userId))
  return (team.workspacePeople || [])
    .filter(person => person.userId != null && !onTeam.has(person.userId))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function postJson(path, body) {
  return request(path, { method: 'POST', body })
}

function addTeamMember(teamId, userId, role) {
  return postJson('/team/addMember', { teamId, userId, role })
}

/**
 * Adds each user in turn. One failure does not stop the rest, so the
 * caller can report exactly who made it and who did not.
 *
 * @returns {Promise<{added: number[], failed: {userId: number, message: string}[]}>}
 */
export async function addTeamMembers(teamId, userIds = [], role = DEFAULT_TEAM_ROLE) {
  const added = []
  const failed = []
  for (const userId of userIds) {
    try {
      await addTeamMember(teamId, userId, role)
      added.push(userId)
    } catch (err) {
      failed.push({ userId, message: err.message || 'Could not add this member.' })
    }
  }
  return { added, failed }
}

// ── Teams seen from a board ──────────────────────────────────
// A board carries only its `teamId`. The team's members and the
// workspace's people are already in the workspace the board was opened
// from, so the board resolves them locally instead of fetching again.

/**
 * The team a board belongs to, in the same shape `flattenTeams` yields
 * so the add-members dialog works on it unchanged. Ids are compared as
 * strings: a board sends a number, other payloads may send strings.
 *
 * @returns {object|null} null when the board has no team, or the team
 *   is not in this workspace
 */
export function teamForBoard(workspace, teamId) {
  if (!workspace || teamId == null) return null
  return flattenTeams([workspace]).find(t => String(t.id) === String(teamId)) ?? null
}

/**
 * The workspace with `people` appended to one team, without mutating the
 * input. Already-present people are skipped, so a retry cannot list
 * someone twice. Returns the same workspace when nothing is new.
 */
export function withTeamMembers(workspace, teamId, people = []) {
  const team = (workspace?.teams || []).find(t => String(t.id) === String(teamId))
  if (!team) return workspace

  const onTeam = new Set((team.members || []).map(m => m.userId))
  const fresh = people.filter(p => !onTeam.has(p.userId))
  if (fresh.length === 0) return workspace

  return {
    ...workspace,
    teams: workspace.teams.map(t =>
      t === team
        ? { ...t, members: [...(t.members || []), ...fresh], memberCount: (t.memberCount ?? 0) + fresh.length }
        : t,
    ),
  }
}

/**
 * The workspace with one person taken off one team, without mutating the
 * input. Returns the same workspace when they were not on it.
 *
 * People belong to a workspace through its teams or by managing it, so
 * someone off their last team is no longer among its people either: the
 * server would refuse to add them, and they come back by invite.
 */
export function withoutTeamMember(workspace, teamId, userId) {
  const team = (workspace?.teams || []).find(t => String(t.id) === String(teamId))
  const members = (team?.members || []).filter(m => m.userId !== userId)
  if (!team || members.length === (team.members || []).length) return workspace

  const teams = workspace.teams.map(t =>
    t === team ? { ...t, members, memberCount: Math.max(0, (t.memberCount ?? 0) - 1) } : t,
  )
  const has = list => (list || []).some(p => p.userId === userId)
  const stays = has(workspace.managers) || teams.some(t => has(t.members))
  return {
    ...workspace,
    teams,
    people: stays ? workspace.people : (workspace.people || []).filter(p => p.userId !== userId),
  }
}

/**
 * Who a card on a team's board can be given to: the team's members and the
 * workspace's managers, each once, by name.
 */
export function assignablePeople(team, workspace) {
  const byId = new Map()
  for (const person of [...(team?.members ?? []), ...(workspace?.managers ?? [])]) {
    if (person.userId != null && !byId.has(person.userId)) byId.set(person.userId, person)
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name))
}

// ── Creating teams ───────────────────────────────────────────
// POST /team/add takes `{teamName, workSpaceId}` (the server's
// spelling) and makes the caller the team's first Team Leader. Only
// workspace managers may (403 otherwise), so the UI only offers
// workspaces whose capabilities.canCreateTeam is set.

/** Workspaces the user may create a team in, sorted by name. */
export function teamHomes(workspaces = []) {
  return workspaces
    .filter(w => w.workspaceId != null && canCreateTeam(w))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Creates a team inside a workspace. Validated here because the server
 * would happily store a blank name.
 *
 * @returns {Promise<{teamId: number, teamName: string, count: number}>}
 */
export async function createTeam({ name, workspaceId } = {}) {
  const teamName = (name || '').trim()
  if (!teamName) throw new Error('Give the team a name.')
  if (workspaceId == null) throw new Error('Pick a workspace for the team.')
  return postJson('/team/add', { teamName, workSpaceId: workspaceId })
}

// ── Managing a team ──────────────────────────────────────────
// Each call rejects with the server's own message (for example the 409
// "A team needs at least one Team Leader…"), which the dialogs show
// inline.

/** PUT /team/{teamId}/members/{userId}/role */
export function changeMemberRole(teamId, userId, role) {
  return request(`/team/${teamId}/members/${userId}/role`, { method: 'PUT', body: { role } })
}

/** DELETE /team/removeMember. Also how you leave a team yourself. */
export function removeTeamMember(teamId, userId) {
  return request('/team/removeMember', { method: 'DELETE', body: { userId, teamId } })
}

/**
 * DELETE /team/{teamId}?confirm=<exact name>. The caller must have
 * typed the team's name; the server checks it again.
 */
export function deleteTeam(teamId, confirmName) {
  return request(`/team/${teamId}?confirm=${encodeURIComponent(confirmName)}`, { method: 'DELETE' })
}
