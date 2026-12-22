import { flattenBoards } from './boardsApi'
import { flattenTeams } from './teamsApi'

// ── Recent boards and teams, for the home page ───────────────
// Boards are ranked by the visits this browser remembers (getRecent).
// Nothing records visits to teams, so a team counts as recent when one of
// its boards was opened or the user joined it, whichever is later.

export const RECENT_COUNT = 5

/** Last opened first; boards never opened here follow, so the list is not empty for a newcomer. */
export function recentBoards(workspaces = [], visits = [], count = RECENT_COUNT) {
  return flattenBoards(workspaces, visits)
    .sort((a, b) => (b.lastVisitedAt ?? 0) - (a.lastVisitedAt ?? 0))
    .slice(0, count)
}

function joinedAt(team) {
  const mine = team.members.find(m => m.userId != null && m.userId === team.me?.userId)
  return Date.parse(mine?.addedAt) || 0
}

export function recentTeams(workspaces = [], visits = [], count = RECENT_COUNT) {
  const openedAt = new Map()
  for (const board of flattenBoards(workspaces, visits)) {
    if (board.teamId == null || !board.lastVisitedAt) continue
    openedAt.set(board.teamId, Math.max(openedAt.get(board.teamId) ?? 0, board.lastVisitedAt))
  }
  const lastTouched = team => Math.max(openedAt.get(team.id) ?? 0, joinedAt(team))
  return flattenTeams(workspaces)
    .sort((a, b) => lastTouched(b) - lastTouched(a))
    .slice(0, count)
}
