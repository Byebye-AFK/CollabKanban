import { useState, useMemo, useCallback } from 'react'
import {
  teamForBoard,
  addTeamMembers,
  removeTeamMember,
  withTeamMembers,
  withoutTeamMember,
} from '../api/teamsApi'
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

  const addMembers = useCallback(async (userIds, role = DEFAULT_TEAM_ROLE) => {
    const result = await addTeamMembers(team.id, userIds, role)
    if (result.added.length > 0) {
      const people = team.workspacePeople
        .filter(p => result.added.includes(p.userId))
        .map(p => ({ ...p, role }))
      setLocal(prev => {
        const base = prev.source === workspace ? prev.value : workspace
        return { source: workspace, value: withTeamMembers(base, team.id, people) }
      })
    }
    return result
  }, [team, workspace])

  /** Rejects with the server's message, leaving the team as it was. */
  const removeMember = useCallback(async (userId) => {
    await removeTeamMember(team.id, userId)
    setLocal(prev => {
      const base = prev.source === workspace ? prev.value : workspace
      return { source: workspace, value: withoutTeamMember(base, team.id, userId) }
    })
  }, [team, workspace])

  return { team, canManage, addMembers, removeMember }
}
