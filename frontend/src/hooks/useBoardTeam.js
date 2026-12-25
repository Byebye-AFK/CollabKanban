import { useState, useMemo, useCallback } from 'react'
import {
  teamForBoard,
  addTeamMembers,
  removeTeamMember,
  withTeamMembers,
  withoutTeamMember,
} from '../api/teamsApi'
import { updateCachedWorkspace } from '../api/dashboardApi'
import { canManageTeam } from '../api/capabilities'
import { DEFAULT_TEAM_ROLE } from '../api/roleLabels'

/**
 * useBoardTeam
 * The team behind a board, resolved from the workspace the board was
 * opened in (no extra fetch), plus the writes the board offers: adding
 * workspace people to that team and removing them from it.
 *
 * Both are folded into local state once answered. The server
 * confirmed each id, and the workspace already holds their name and
 * email, so there is nothing left to ask it for.
 */
export function useBoardTeam(workspace, teamId) {
  // Local changes are remembered against the workspace they were made
  // on. Given a different workspace (another board, a fresh payload) they
  // no longer apply, which resets without an effect that could loop.
  const [local, setLocal] = useState({ source: workspace, value: workspace })
  const current = local.source === workspace ? local.value : workspace

  const team = useMemo(() => teamForBoard(current, teamId), [current, teamId])
  const canManage = team !== null && canManageTeam(team)

  // The cached copy changes too: the sidebar and back/forward open boards
  // from it, and would otherwise bring the old team back.
  const change = useCallback((apply) => {
    setLocal(prev => ({
      source: workspace,
      value: apply(prev.source === workspace ? prev.value : workspace),
    }))
    updateCachedWorkspace(workspace.workspaceId, apply)
  }, [workspace])

  const addMembers = useCallback(async (userIds, role = DEFAULT_TEAM_ROLE) => {
    const result = await addTeamMembers(team.id, userIds, role)
    if (result.added.length > 0) {
      const people = team.workspacePeople
        .filter(p => result.added.includes(p.userId))
        .map(p => ({ ...p, role }))
      change(ws => withTeamMembers(ws, team.id, people))
    }
    return result
  }, [team, change])

  /**
   * Rejects with the server's message, leaving the team as it was. A 404
   * means they were already off the team, which is what was asked for.
   */
  const removeMember = useCallback(async (userId) => {
    try {
      await removeTeamMember(team.id, userId)
    } catch (err) {
      if (err.status !== 404) throw err
    }
    change(ws => withoutTeamMember(ws, team.id, userId))
  }, [team, change])

  return { team, canManage, addMembers, removeMember }
}
