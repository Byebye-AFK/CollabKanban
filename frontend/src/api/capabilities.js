// ── Capabilities ─────────────────────────────────────────────
// The server decides who may do what and sends the answer as flags on
// each workspace, team and board. This module is the only place the UI
// asks "can I …"; components never look at a role. A missing flag means
// "no": the UI would rather hide a button that would have worked than
// offer one the server will refuse.

const yes = value => value === true

export const isWorkspaceManager = ws => yes(ws?.isManager)
export const isWorkspaceOwner = ws => yes(ws?.isOwner)
export const canManageWorkspace = ws => yes(ws?.capabilities?.canManageWorkspace)
export const canDeleteWorkspace = ws => yes(ws?.capabilities?.canDeleteWorkspace)
export const canCreateTeam = ws => yes(ws?.capabilities?.canCreateTeam)
export const canCreateBoardWithNewTeam = ws => yes(ws?.capabilities?.canCreateBoardWithNewTeam)

export const canManageTeam = team => yes(team?.capabilities?.canManageTeam)
export const canCreateBoardIn = team => yes(team?.capabilities?.canCreateBoard)
export const canDeleteTeam = team => yes(team?.capabilities?.canDelete)

export const canEditBoard = board => yes(board?.canEdit)
export const canManageBoard = board => yes(board?.canManage)
export const canShareBoard = board => yes(board?.canShare)

/** The workspace's teams a board may be created in. */
export function teamsWhereBoardCanBeCreated(workspace) {
  return (workspace?.teams ?? []).filter(canCreateBoardIn)
}

/** Whether a board can be made in this workspace at all, in an existing team or a new one. */
export const canCreateBoardAnywhereIn = ws =>
  teamsWhereBoardCanBeCreated(ws).length > 0 || canCreateBoardWithNewTeam(ws)

/** Why a control is disabled, in words a person can act on. */
export const REASONS = {
  addPeople: 'Only Team Leaders and workspace managers can add people',
  changeRole: 'Only Team Leaders and workspace managers can change roles',
  removePeople: 'Only Team Leaders and workspace managers can remove people',
  deleteTeam: 'Only workspace managers can delete this team',
  createTeam: 'Only workspace managers can create teams',
  newTeam: 'Only workspace managers can create a board with a new team',
  createBoard: 'Only Team Leaders and workspace managers can create boards',
  noWorkspace: 'Create a workspace first',
  viewOnly: 'You can view this board but not change it',
}
