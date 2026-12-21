# Access

## Overview
`AccessPolicy` is the single home of the access rules, and `LeadershipService`
keeps the two "never zero" invariants (a team always has a Team Leader, a
workspace always has a manager). Roles live on the team: a workspace has only
managers, and a team has `TEAM_LEADER`, `MEMBER` and `VIEWER`. `AccessPolicy`
answers yes/no for an explicitly passed user and never reads the
`SecurityContext`, so the same rules serve HTTP requests and STOMP frames.

## Permission table (the contract)
| Action | Who |
|---|---|
| Read a board (HTTP and STOMP subscribe) | manager of its workspace, or any role on its team |
| Edit a board: cards, columns, kanban mode | manager, or TEAM_LEADER / MEMBER on its team |
| Create a board in an existing team | manager, or TEAM_LEADER of that team |
| Create a board with no team picked (server creates a team named after it, creator leads it) | manager only |
| Delete a board | manager, or TEAM_LEADER of its team |
| Add a member to a team (must already be in the workspace), change a role, remove a member | manager, or TEAM_LEADER of that team |
| Leave a team yourself | anyone on it (the leader guard applies) |
| Create a team (creator becomes its TEAM_LEADER) | manager |
| Delete a team (type the exact team name) | manager |
| Add / remove a workspace manager | manager; the owner cannot be removed |
| Rename or manage the workspace | manager |
| Delete the workspace | the owner; any manager if the owner deleted their account |
| Assign a card | the assignee must be able to read the board (else 400) |

"In a workspace" is derived: a manager row, or a `team_members` row on any
team of the workspace (`WorkspaceMemberRepo.isWorkspaceMember`).

## Interface
- `AccessPolicy` (`@Service`, constructor-injected with `WorkspaceMemberRepo`
  and `TeamMemberRepo`):
  - Facts: `isManager(user, workspace)`, `teamRole(user, team)`,
    `isWorkspaceMember(user, workspace)`, `isOwner(user, workspace)`.
  - Decisions: `canReadBoard`, `canEditBoard`, `canDeleteBoard`,
    `canManageTeam`, `canCreateBoardIn`, `canCreateTeam`, `canDeleteTeam`,
    `canManageWorkspace`, `canDeleteWorkspace`.
  - Static helpers `canRead(manager, role)`, `canEdit(manager, role)`,
    `canManage(manager, role)`: the same rules on already-known facts, used by
    the workspace listing so it needs no query per board. Also `grantableRoles(manager, role)`, `canShare`,
    `canInviteDirectly` for share links (see `Invite/README.md`); `BoardResponse` carries them as
    `grantableRoles`, `canShare`, `canInviteDirectly`.
- `LeadershipService` (`@Service`, `@Transactional`):
  - `guardLeaderLoss(Team, Users)`: locks the team row
    (`TeamRepo.lockTeam`, pessimistic write), then recounts leaders. 409 "A
    team needs at least one Team Leader. Make someone else Team Leader first."
    when the target is the only one. Call before a demote, remove or leave.
  - `guardManagerRemoval(Workspace, Users)`: locks the workspace row, 409 "The
    workspace owner cannot be removed." or "A workspace needs at least one
    manager."
  - `guardAccountDeletion(Users)` (returns the ids of boardless teams the user alone belongs to; these are deleted with the account instead of refusing): locks (lowest id first) every team the user
    leads and every workspace they manage, and refuses with 409 listing the
    names: "You are the only Team Leader of: A, B. Hand over before deleting
    your account."

## Invariants
- `AccessPolicy` methods never throw; a null user, workspace, team or board
  gives false/null. Callers choose the error: `WorkSpace/WorkspaceAccess` maps
  denials to 401/403/404 for the signed-in caller, and
  `Websockets/StompAuthInterceptor` maps `canReadBoard` to `AccessDeniedException`.
- `guardManagerRemoval` reads `owner_id` from the row under the lock (`WorkspaceRepo.findOwnerId`).
- Guards run inside the caller's transaction, before the change, and the lock
  is held until that transaction ends.

## Side Effects
- `AccessPolicy`: read-only queries. `LeadershipService`: row locks only.

## Verification
- `AccessPolicyTest` (every row above, including a manager of another
  workspace and VIEWER), `LeadershipServiceTest` (Mockito, no database), and
  `WorkSpace/PerTeamRolesIntegrationTest` (real Postgres). Run: `mvn test`.
