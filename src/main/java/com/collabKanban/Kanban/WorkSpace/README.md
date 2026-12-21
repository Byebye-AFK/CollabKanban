# WorkSpace

## Overview
Workspaces and their managers: JPA entities, repositories, services,
controller and `WorkspaceAccess`, the HTTP-facing authorization helper. A
workspace row set holds only managers (`WorkspaceRole.MANAGER`); everyone else
is "in" a workspace only through the teams they are on (see `Team`). The
workspace has an `owner` (its creator; null once they delete their account).
`GET /workspace/mine` is the main data source for the frontend.

## Interface
- `WorkspaceController` (`@RequestMapping("workspace")`):
  - `POST /workspace/create`: body `CreateWorkspaceReq`; the creator gets a
    MANAGER row and becomes `owner`. Returns `WorkSpaceResponse`.
  - `GET /workspace/mine`: `List<WorkSpaceResponse>`, only workspaces the
    caller is in (manager, or on one of its teams).
  - `DELETE /workspace/{id}`: the owner (any manager if the owner is gone).
  - `POST /workspace/{id}/managers`, body `{userId}`; `DELETE
    /workspace/{id}/managers/{userId}`: manager only. The target must already
    be in the workspace. Both return the current managers (`UserResponse[]`).
    The owner and the last manager cannot be removed (409).
  - `/member/addmembership` and `Role` (OWNER/ADMIN/MEMBER/VIEWER) are gone.
- `WorkspaceService`: `createWorkspace`, `getMyWorkspaces`, `deleteWorkspace`.
- `WorkspaceMemberService`: `addManager(workspaceId, userId)`, `removeManager(...)`.
- `WorkspaceAccess` (`@Service`): `currentUser()` and `require...` methods
  that turn `AccessPolicy` decisions into 401/403/404 with plain-English
  messages: `requireManager`, `requireCanCreateTeam`,
  `requireCanCreateBoardWithNewTeam`, `requireCanDeleteWorkspace`,
  `requireCanManageTeam`, `requireCanCreateBoardIn`, `requireCanDeleteTeam`,
  `requireBoardReader`, `requireBoardEditor`, `requireCanDeleteBoard`.
- `Workspace` (`@Entity`): `workspaceId`, `name`, `version` (`@Version`),
  `owner` (`@ManyToOne`, column `owner_id`, nullable), `members`, `boards`,
  `teamsBworkspace`.
- `WorkspaceMembers` (`@Entity`): `user`, `workspace`, `role`
  (`WorkspaceRole`, only MANAGER; DB CHECK), unique (userId, workspaceId).
- `WorkspaceMemberRepo`: the two derived-membership queries
  (`isWorkspaceMember`, `findWorkspacesOf`), `findEveryoneIn`, `findManagers`,
  `findWorkspacesManagedBy`, `existsByUserAndWorkspace`, `countByWorkspace`.
- `WorkspaceRepo`: `lockWorkspace(Long)` (pessimistic write), `clearOwner(Users)`.

## Response shape of `GET /workspace/mine`
`{workSpaceId, name, isManager, isOwner, me, capabilities{canManageWorkspace,
canDeleteWorkspace, canCreateTeam, canCreateBoardWithNewTeam}, members,
managers, teams[{teamId, teamName, count, myRole, members[{userId, userName,
userEmail, role, addedAt}], capabilities{canManageTeam, canCreateBoard,
canDelete}}], boards[{..., teamId, teamName, myRole, isManager, canEdit,
canManage}]}`. `me` is the caller as a `UserResponse`. Managers see every team
and board; everyone else only the teams they are on and those teams' boards.
`isManager`/`isOwner` are boxed `Boolean`s so the JSON names stay exact
(`ResponseShapeTest` pins them).

## Who sees which people
Managers and Team Leaders (they run the "add from workspace" picker) get `members` (everyone in the workspace)
and `managers` with emails. Everyone else gets only the people of their own teams in `members`, and `managers`
with `userEmail` null. A board the caller cannot read is a 404 "Board not found" everywhere; a reader who cannot
edit gets 403 "You can view this board but not change it."

## Query cost
`GET /workspace/mine` is bounded by `WorkspaceListingStatementCountTest` (9 statements for 3 or 12 teams):
`hibernate.default_batch_fetch_size=50`, one JOIN FETCH for teams and members, and manager/owner flags derived
from the loaded managers.

## Invariants
- The caller is always `WorkspaceAccess.currentUser()`. No valid token: 401.
- `deleteWorkspace` deletes boards first, then teams, then memberships, then
  the workspace, flushing between steps so no foreign key is violated.
- `addManager`: 409 if already a manager; 400 "`<name>` is not in this
  workspace". `removeManager` runs `LeadershipService.guardManagerRemoval`.
- Manager changes are logged at INFO (`manager_added`, `manager_removed`).

## Verification
- `WorkspaceServiceTest`, `WorkspaceMemberServiceTest`, `WorkspaceAccessTest`,
  `WorkspaceDeletionTest`, `PerTeamRolesIntegrationTest`. Run: `mvn test`.

## Join requests in the listing
`GET /workspace/mine` sets `pendingRequests` on each team the caller can manage (unexpired PENDING join requests,
from one grouped query, `JoinRequestRepo.countPendingForManager`); other teams get 0. See `Invite/README.md`.
