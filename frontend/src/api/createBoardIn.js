import { createBoard } from './boardApi'
import { cacheWorkspace, withBoard, getDashboard } from './dashboardApi'
import { addTeamMembers, withTeamMembers } from './teamsApi'

/** The workspace as the server now sees it, or null when the reload fails. */
async function reloadedWorkspace(workspaceId) {
  try {
    const { workspaces } = await getDashboard()
    return workspaces.find(w => w.workspaceId === workspaceId) ?? null
  } catch {
    return null
  }
}

/**
 * Creates a board in a workspace and opens it, for every "New board" button.
 *
 * The new board goes last, then the picked people join its team. The cache
 * is updated before opening so the board page already shows both. If anyone
 * was not added the board is not opened: the dialog reports who, and opens
 * it itself through the returned `open`.
 *
 * @param {object} workspace the workspace to create in
 * @param {{name: string, teamId: number|null, userIds?: number[]}} values
 *   what CreateBoardModal submits
 * @param {(boardId, workspace, boardName) => void} [onOpenBoard]
 * @returns {Promise<{failed: Array, open: Function}>}
 */
export async function createBoardIn(workspace, { name, teamId, userIds = [] }, onOpenBoard) {
  const board = await createBoard({
    name,
    teamId,
    workspaceId: workspace.workspaceId,
    position: (workspace.boards ?? []).length,
  })
  // With no team picked the server made one, which this workspace copy
  // does not know yet: reload, so the board opens with its team and flags.
  if (teamId == null) {
    const fresh = await reloadedWorkspace(workspace.workspaceId)
    const created = fresh?.boards.find(b => b.boardId === board.boardId)
    const updated = created ? fresh : withBoard([workspace], workspace.workspaceId, board)[0]
    if (!created) cacheWorkspace(updated)
    const open = () => onOpenBoard?.(board.boardId, updated, board.name)
    open()
    return { failed: [], open }
  }
  const { added, failed } = await addTeamMembers(teamId, userIds)
  const joined = (workspace.people ?? []).filter(p => added.includes(p.userId))
  const [withNewBoard] = withBoard([workspace], workspace.workspaceId, board)
  const updated = withTeamMembers(withNewBoard, teamId, joined)
  cacheWorkspace(updated)

  const open = () => onOpenBoard?.(board.boardId, updated, board.name)
  if (failed.length === 0) open()
  return { failed, open }
}
