// ── Dashboard data ───────────────────────────────────────────
// GET /workspace/mine returns every workspace the caller belongs to,
// each carrying its teams, members and boards. Its DTO shape differs
// from what the components read, so normalizeWorkspace() below maps it
// once at the boundary.
//
// When the call fails (server down, no token) getDashboard() rejects and
// each page shows its own error state. An empty list is a real answer:
// someone who belongs to no workspace yet sees empty states and can
// create one.

import { boardProgress } from './boardsApi'
import { request } from './client'
import { avatarUrl } from './profileApi'

/**
 * DELETE /workspace/{workspaceId}
 * Removes the workspace and, on the server, its boards, columns, cards,
 * teams and memberships. Anyone the server does not allow (see capabilities.canDeleteWorkspace) is rejected with 403.
 * @param {number} workspaceId
 */
export async function deleteWorkspace(workspaceId) {
  if (workspaceId == null) throw new Error('Workspace is required.')
  return request(`/workspace/${workspaceId}`, { method: 'DELETE' })
}

// ── Recently visited (persisted locally) ─────────────────────
const RECENT_KEY = 'kanban_recent'

export function rememberVisit(entry) {
  try {
    const prev = getRecent()
    const next = [{ ...entry, at: Date.now() }, ...prev.filter(r => r.boardId !== entry.boardId)]
    localStorage.setItem(RECENT_KEY, JSON.stringify(next.slice(0, 8)))
  } catch { /* storage unavailable — recents are a nicety, never a failure */ }
}

export function getRecent() {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')
  } catch {
    return []
  }
}

/** Drops one board from the recent list, so a deleted board is not still "last opened". */
export function forgetVisit(boardId) {
  try {
    const next = getRecent().filter(r => r.boardId !== boardId)
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch { /* storage unavailable — recents are a nicety, never a failure */ }
}

export function relativeTime(ts) {
  if (!ts) return '—'
  const mins = Math.round((Date.now() - ts) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.round(hrs / 24)
  return days === 1 ? 'yesterday' : `${days}d ago`
}

function summarise(workspaces, recent) {
  const teamCount = workspaces.reduce((n, w) => n + w.teams.length, 0)
  const boardCount = workspaces.reduce((n, w) => n + w.boards.length, 0)
  // Derived rather than read off the board: boards carry columns, older
  // payloads may carry counters, and a board may report neither. Reading
  // `b.cards - b.done` directly turned the whole tile into NaN the
  // moment one board lacked them.
  const openCards = workspaces.reduce(
    (n, w) =>
      n +
      w.boards.reduce((m, b) => {
        const progress = boardProgress(b)
        return m + (progress.total - progress.done)
      }, 0),
    0,
  )

  const lastVisitedBoard = recent[0] || null
  const lastWorkspace = workspaces[0] || null

  return { teamCount, boardCount, openCards, lastWorkspace, lastVisitedBoard }
}

// ── Normalisation ────────────────────────────────────────────
// The Spring DTOs and the shape this UI reads have drifted apart:
// WorkSpaceResponse sends `workSpaceId`, members as objects and teams
// as `{teamName, count}`, plus the capability flags (isManager, isOwner,
// capabilities, myRole, canEdit, canManage) the UI reads through
// ./capabilities. Normalising once, here at the boundary, keeps
// every component reading one shape and means a future DTO change is a
// one-file fix rather than a hunt through the render tree.
//
// Everything is guarded: an unexpected shape degrades to an empty list
// rather than throwing halfway through a render.

/** Pulls a display name out of either a UserResponse or a bare string. */
function memberName(member) {
  if (typeof member === 'string') return member
  return member?.userName || member?.name || member?.userEmail || 'Unknown'
}

/**
 * A member with the id the team endpoints need. A bare string has no id, so it gets null and can never be submitted.
 */
function toPerson(member) {
  if (typeof member === 'string') return { userId: null, name: member, email: null }
  return {
    userId: member?.userId ?? null,
    name: memberName(member),
    email: member?.userEmail ?? null,
    ...(member?.avatarPath ? { avatarUrl: avatarUrl(member.avatarPath) } : {}),
    // Team members also carry their role and when they were added.
    ...(member?.role ? { role: member.role } : {}),
    ...(member?.addedAt ? { addedAt: member.addedAt } : {}),
  }
}

/** Capability flags are passed through untouched; capabilities.js reads them. */
function toCapabilities(capabilities) {
  return capabilities && typeof capabilities === 'object' ? { ...capabilities } : {}
}

function normalizeTeam(team, index) {
  return {
    id: team?.id ?? team?.teamId ?? `t${index}-${team?.teamName || team?.name || index}`,
    name: team?.teamName || team?.name || 'Untitled team',
    memberCount: team?.count ?? team?.memberCount ?? 0,
    members: (team?.members || []).map(toPerson),
    myRole: team?.myRole ?? null,
    capabilities: toCapabilities(team?.capabilities),
    pendingRequests: Number(team?.pendingRequests) || 0,
  }
}

/**
 * Boards keep whatever card information the payload carried: `columns`
 * from the API, or explicit `cards`/`done` counters if a payload has them. boardsApi derives progress from whichever is there.
 */
function normalizeBoard(board) {
  return {
    boardId: board?.boardId ?? board?.id,
    name: board?.name || 'Untitled board',
    ...(board?.teamId != null ? { teamId: board.teamId } : {}),
    ...(board?.teamName ? { teamName: board.teamName } : {}),
    myRole: board?.myRole ?? null,
    isManager: board?.isManager === true,
    canEdit: board?.canEdit === true,
    canManage: board?.canManage === true,
    ...(Array.isArray(board?.columns) ? { columns: board.columns } : {}),
    ...(typeof board?.cards === 'number' ? { cards: board.cards } : {}),
    ...(typeof board?.done === 'number' ? { done: board.done } : {}),
  }
}

/** Maps one API workspace onto the shape every component reads. */
export function normalizeWorkspace(workspace, index = 0) {
  return {
    workspaceId: workspace?.workspaceId ?? workspace?.workSpaceId ?? index,
    name: workspace?.name || 'Untitled workspace',
    isManager: workspace?.isManager === true,
    isOwner: workspace?.isOwner === true,
    capabilities: toCapabilities(workspace?.capabilities),
    members: (workspace?.members || []).map(memberName),
    people: (workspace?.members || []).map(toPerson),
    managers: (workspace?.managers || []).map(toPerson),
    // The signed-in user as the server sees them; how "yourself" is found.
    me: workspace?.me ? toPerson(workspace.me) : null,
    teams: (workspace?.teams || []).map(normalizeTeam),
    boards: (workspace?.boards || []).map(normalizeBoard),
  }
}

// ── Last load, kept in memory ────────────────────────────────
// The sidebar lists every workspace's boards, including while a board
// is open — a page that never calls getDashboard() itself. Rather than
// fetch /workspace/mine again for that, it reads what the page it came
// from already loaded. A board is only ever opened from such a page, so
// this is filled by the time anyone asks.
let lastWorkspaces = []

/** Forgets the last load, so the next user on this page never sees it. */
export function clearCachedWorkspaces() {
  lastWorkspaces = []
}

/** The workspaces from the most recent getDashboard(), or [] before one. */
export function getCachedWorkspaces() {
  return lastWorkspaces
}

/** The workspaces with `board` appended to one of them, without mutating the input. */
export function withBoard(workspaces, workspaceId, board) {
  return workspaces.map(ws =>
    ws.workspaceId === workspaceId
      ? { ...ws, boards: [...(ws.boards || []), normalizeBoard(board)] }
      : ws,
  )
}

/**
 * Swaps one workspace in the cached load for an updated copy (a new
 * board, new team members), so the board it opens already shows the
 * change without refetching /workspace/mine.
 */
export function cacheWorkspace(workspace) {
  lastWorkspaces = lastWorkspaces.map(ws =>
    ws.workspaceId === workspace.workspaceId ? workspace : ws,
  )
}

/**
 * Applies `change` to the cached copy of one workspace, if there is one.
 * For a page whose own copy may be older than the cached one.
 */
export function updateCachedWorkspace(workspaceId, change) {
  lastWorkspaces = lastWorkspaces.map(ws =>
    ws.workspaceId === workspaceId ? change(ws) : ws,
  )
}

/** Drops one workspace from the cached load. Returns the list now cached. */
export function forgetWorkspace(workspaceId) {
  lastWorkspaces = lastWorkspaces.filter(ws => ws.workspaceId !== workspaceId)
  return lastWorkspaces
}

/** Drops one board from every cached workspace. Returns the list now cached. */
export function forgetBoard(boardId) {
  lastWorkspaces = lastWorkspaces.map(ws => ({
    ...ws,
    boards: (ws.boards || []).filter(b => b.boardId !== boardId),
  }))
  return lastWorkspaces
}

/** Stats the dashboard tiles read, recomputed after a workspace or board is removed. */
export function workspaceStats(workspaces) {
  return summarise(workspaces, getRecent())
}

/**
 * Loads everything the dashboard renders. Rejects when the server cannot
 * be reached or refuses; resolves with an empty list for someone who is
 * in no workspace yet.
 * @returns {Promise<{workspaces: Array, stats: Object}>}
 */
export async function getDashboard() {
  const payload = await request('/workspace/mine')
  const workspaces = (Array.isArray(payload) ? payload : []).map(normalizeWorkspace)
  lastWorkspaces = workspaces
  return { workspaces, stats: summarise(workspaces, getRecent()) }
}

/**
 * POST /workspace/create
 * Creates a workspace with the caller as its OWNER, adds it to the cached
 * load (so the sidebar shows it straight away) and returns it normalised.
 * @param {string} name
 */
export async function createWorkspace(name) {
  const trimmed = (name || '').trim()
  if (!trimmed) throw new Error('Give the workspace a name.')
  const created = normalizeWorkspace(await request('/workspace/create', { method: 'POST', body: { name: trimmed } }))
  lastWorkspaces = [...lastWorkspaces.filter(ws => ws.workspaceId !== created.workspaceId), created]
  return created
}
