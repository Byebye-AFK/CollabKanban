# Team

## Overview
Teams inside a workspace and the roles people hold on them. Each
`team_members` row carries a `TeamRole` (`TEAM_LEADER`, `MEMBER`, `VIEWER`),
who added the person (`addedBy`, null once that account is deleted) and when
(`addedAt`). Who may do what is decided by `Access/AccessPolicy` and applied by
`WorkSpace/WorkspaceAccess`; the "a team always has a Team Leader" guard is
`Access/LeadershipService`.

## Interface
- `TeamController` (`@RequestMapping("team")`). The caller comes from
  `WorkspaceAccess.currentUser()`, never from the request.
  - `POST /team/add`: body `CreateTeamReq`, manager only; the creator becomes
    the team's TEAM_LEADER. Returns `TeamResponse`.
  - `POST /team/addMember`: body `TeamMemberCreateReq` (`userId`, `teamId`,
    optional `role`, default MEMBER). Manager or the team's Team Leader. The
    person must already be in the workspace. Returns `TeamMemberRes`.
  - `PUT /team/{teamId}/members/{userId}/role`: body `{role}`
    (`TeamRoleReq`). Manager or Team Leader; leader guard. Returns the updated
    `TeamResponse`.
  - `DELETE /team/removeMember`: body `TeamMemberCreateReq`. Manager or Team
    Leader, or the person themselves (leave); leader guard. Returns `TeamMemberRes`.
  - `DELETE /team/{teamId}?confirm=<exact team name>`: manager only. 400 "Type
    the team name to confirm" on a mismatch. Deletes the team's boards (through
    `BoardService.deleteBoardUnchecked`), memberships and the team.
- `TeamService`: `createTeam(CreateTeamReq)`, `deleteTeam(Long, String)`.
- `TeamMembersService`: `addMembers`, `removeMembers`, `changeRole(teamId, userId, role)`.
- `TeamMapper`: pure `Team` to `TeamResponse` mapping for one viewer (their
  `myRole`, member list, `capabilities`), plus `toUserResponse`.
- `Team` (`@Entity`): `teamId`, `name`, `count`, `version` (`@Version`),
  `teamMembers` (cascade ALL), `workspaces`, `boards` (no cascade).
- `TeamMembers` (`@Entity`): `members` (user), `teams`, `role`, `addedBy`,
  `addedAt`; unique (userId, teamId). The database CHECK only allows the three roles.
- `TeamRepo`: `findByteamId`, `lockTeam(Long)` (pessimistic write),
  `deleteByUserandTeam` (bulk JPQL delete, clears the persistence context).
- `TeamMemberRepo`: `findRole`, `findByMembersAndTeams`, `countByTeams`,
  `countByTeamsAndRole`, `findTeamsLedBy`, `findTeamsOf`, `clearAddedBy`, plus
  the older finders.

## Invariants
- `addMembers` checks: 400 ids missing; 404 team; 403 unless manager/Team
  Leader; 404 user; 400 "`<name>` is not in this workspace"; 409 already on the team.
- `removeMembers`: anyone may remove themselves, otherwise manager/Team Leader
  (403); 404 if not on the team; then the leader guard (409).
- `changeRole`: 400 without a role; manager/Team Leader; 404 if not on the
  team; the guard runs for every change away from TEAM_LEADER.
- `Team.count` always equals the number of `TeamMembers` rows after a write.
- Every role change is logged at INFO (`team_role_changed`,
  `team_member_added`, `team_member_removed`, `team_created`, `team_deleted`),
  with ids only, no names or emails.

## Side Effects
- `createTeam` saves the team (`count = 1`) and the creator's TEAM_LEADER row.
- `deleteTeam` deletes boards (columns and cards cascade), then the team and
  its `TeamMembers` (cascade); the database also cascades on `team_id`.

## Verification
- `TeamServiceTest`, `TeamMembersServiceTest` (Mockito) and
  `WorkSpace/PerTeamRolesIntegrationTest`. Run: `mvn test`.
