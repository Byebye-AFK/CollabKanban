# Access

## Overview
`AccessPolicy` is the single home of the access rules. It answers yes/no for an
explicitly passed user and never reads the `SecurityContext`, so the same rules
serve HTTP requests and STOMP frames (which have no `SecurityContext`).

## Interface
- `AccessPolicy` (`@Service`), constructor-injected with `WorkspaceMemberRepo`
  and `TeamMemberRepo`:
  - `roleIn(Users, Workspace)`: the user's `Role`, or null if not a member (or
    an argument is null).
  - `canReadBoard(Users, Board)`: any workspace role.
  - `canEditBoard(Users, Board)`: OWNER, ADMIN or MEMBER; on a team board a
    MEMBER must be on the team (OWNER and ADMIN are exempt).
  - `canManageWorkspace(Users, Workspace)`: OWNER or ADMIN.
  - Constants `EDITORS` and `MANAGERS`.

## Invariants
- Methods never throw; null user, workspace or board gives false/null.
- Callers choose the error: `WorkSpace/WorkspaceAccess` maps denials to
  401/403/404 `ResponseStatusException`s for the signed-in caller, and
  `Websockets/StompAuthInterceptor` maps `canReadBoard` to `AccessDeniedException`.

## Side Effects
- Read-only queries through the two repositories.

## Verification
- `src/test/java/com/collabKanban/Kanban/Access/AccessPolicyTest.java`
  (Mockito, no database). Run: `mvn test` (from the repository root).
