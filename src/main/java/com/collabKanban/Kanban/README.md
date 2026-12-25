# Kanban (`com.collabKanban.Kanban`)

## Overview
Root package of the CollabKanban Spring Boot backend. It holds only the
application entry point. Every feature lives in a sub-package, organized by
domain: users, workspaces, teams, boards and columns, cards, plus shared
request/response types, error mapping, security and STOMP messaging.

## Interface
- `KanbanApplication` (`@SpringBootApplication`): `main(String[])` calls
  `SpringApplication.run`. Component scanning covers every sub-package below.
- Sub-packages:
  - [`UserSpace`](./UserSpace/README.md): the `Users` entity, signup, login
    (JWT), self-service account delete, own profile and picture. `/user/**`,
    `/avatars/**`.
  - [`WorkSpace`](./WorkSpace/README.md): workspaces and their managers,
    `GET /workspace/mine` (the main read used by the frontend), and
    `WorkspaceAccess`, the shared permission check. `/workspace/**`.
  - [`Team`](./Team/README.md): teams within a workspace, per-team roles (`TeamRole`), member add/remove/role change, team delete.
    `/team/**`.
  - [`Boards`](./Boards/README.md): `Board` and `Colum` entities, their
    services and `BoardMapper`. `/board/**`, `/column/**`.
  - [`Card`](./Card/README.md): the `Card` entity with `@Version`, card CRUD
    and move, and the after-commit STOMP broadcast. `/card/**`.
  - [`Whiteboard`](./Whiteboard/README.md): a board's shared canvas of tasks, placed cards, shapes and arrows,
    with push-to-card. `/board/{boardId}/whiteboard/**`, `/whiteboard/**`.
  - [`DTO`](./DTO/README.md): request bodies.
  - [`Response`](./Response/README.md): response shapes (Workspace → Board →
    Column → Card nesting).
  - [`Access`](./Access/README.md): `AccessPolicy`, the pure yes/no access
    rules shared by HTTP (`WorkspaceAccess`) and STOMP.
  - [`Errors`](./Errors/README.md): `GlobalExceptionHandler`, which maps
    optimistic-lock, not-found and constraint-violation exceptions.
  - [`authentication`](./authentication/README.md): Spring Security, JWT,
    Google OAuth2, CORS.
  - [`Invite`](./Invite/README.md): share links and join requests (`POST /invites`, `/invites/preview`,
    `/invites/accept`, `GET /teams/{id}/invites`, `DELETE /invites/{id}`, `GET /teams/{id}/join-requests`,
    `POST /join-requests/{id}/approve|reject`, `GET /join-requests/status|mine`).
  - [`Websockets`](./Websockets/README.md): the receive-only STOMP endpoint
    `/ws`, its CONNECT/SUBSCRIBE checks and the simple broker on `/topic`.

## Invariants
- Permissions are decided by `Access/AccessPolicy` (pure rules, user passed in);
  `WorkSpace/WorkspaceAccess` applies them to HTTP requests, always from the caller that `JwtFilter` put in the SecurityContext, never from an
  id in the request body:
  - roles live on the team (`TEAM_LEADER`, `MEMBER`, `VIEWER`); a workspace
    has only managers;
  - a board is readable by its workspace's managers and anyone on its team;
    editable by managers, TEAM_LEADERs and MEMBERs; VIEWERs are read-only;
  - managers create and delete teams and manage managers; a Team Leader
    manages their team's people and boards;
  - a team always keeps a Team Leader and a workspace a manager
    (`Access/LeadershipService`, row locks); the full table is in
    [`Access`](./Access/README.md).
- Cross-package service calls:
  - `Boards`, `Card`, `Team` and `WorkSpace` services →
    `WorkSpace.WorkspaceAccess` (which uses `Access.AccessPolicy`);
    `Team` and `UserSpace` services → `Access.LeadershipService`;
    `Team.TeamService` → `Boards.BoardService.deleteBoardUnchecked`.
  - `WorkSpace.WorkspaceService.getMyWorkspaces` →
    `Boards.BoardService.toResponse(board, isManager, role)` (maps loaded boards, no re-query).
  - `UserSpace` → `authentication.JwtService` to issue tokens.
  - `authentication` and `Websockets` → `UserSpace.UserRepo` (via
    `MyuserDetailsService`).
- Ownership cascades: `Workspace` → `Board` → `Colum` → `Card`, all
  `cascade=ALL`. The board → column and column → card links also have
  `orphanRemoval=true`. Deleting a workspace removes everything under it.
  Whiteboard tasks are not mapped as associations: the database removes them
  with their board and clears their card when it is deleted.
- `Card`, `WhiteboardItem` and `WhiteboardShape` (like `Team` and `Workspace`) have optimistic
  locking. A card move or edit returns 409 when the client's `version` is
  stale, or when two overlap on the server.
- Controllers return 200 with the body. Every failure is a
  `ResponseStatusException` (400/401/403/404/409) thrown by a service.

## Side Effects
- On startup: Flyway migrates the schema, JPA connects to PostgreSQL with
  `ddl-auto=validate` (see Database schema below), and
  `JwtService` loads its signing key from `jwtsecret`. If that is unset, it
  generates a temporary key and logs a warning.
- No beans are registered in this root package beyond Boot auto-configuration.

## Verification
- Run: `mvn test` (from the repository root). The unit tests under
  `src/test/java/.../Kanban/<package>/` need no database.
  `KanbanApplicationTests` starts the full context and needs PostgreSQL.

## Database schema (Flyway)
- Schema changes are SQL migrations in `src/main/resources/db/migration`.
  Hibernate only validates (`spring.jpa.hibernate.ddl-auto=${ddlauto:validate}`),
  so an entity change without a migration fails startup.
- `V1__baseline.sql` is the schema Hibernate generated before Flyway existed.
  With `baseline-on-migrate=true` and `baseline-version=1`, a non-empty
  database without Flyway history is marked version 1 (V1 is not run); an empty
  one runs V1.
- To change the schema: add `V2__short_description.sql` (next number, two
  underscores, never edit an applied file), write plain SQL, update the entity,
  run `mvn test`. Use `ddlauto=update` only for throwaway experiments.
- `V2__per_team_roles.sql` moves roles from the workspace to the team (see the
  release note below). `db/reports/V2_access_diff_report.sql` is a read-only
  report kept outside `db/migration` so Flyway never runs it.

- `V4__verified_email.sql` adds `users.email_verified` (true for existing accounts without a password, which only
  Google sign-in creates) and `users.token_version` (0 for existing accounts).

- `V6__whiteboard.sql` adds `whiteboard_item` and widens `card.description` to
  `text` with a 2000-character check. Release the backend before the frontend.
- `V7__whiteboard_canvas.sql` adds `whiteboard_item.x`/`y` (existing tasks laid out in a grid, five to a row, in list
  order) and the tables `whiteboard_shape` and `whiteboard_arrow`. Additive, so the previous backend keeps working
  during the rollout. Release the backend before the frontend.

- `V8__card_and_column_indexes.sql` indexes `card(column_id)` and `colum(board_id)`. Additive.

## Releasing per-team roles
V2 is a one-way data migration: workspace OWNER/ADMIN become MANAGER (the first
OWNER, else ADMIN, becomes `owner`; a workspace with members but no OWNER/ADMIN promotes its first MEMBER, else first VIEWER), team roles are mapped from the old
workspace role (OWNER/ADMIN to TEAM_LEADER), people with no workspace access
lose their team rows, leaderless teams get a leader, boards with no team, and members on no team, move to
a "General" team (an existing "General" is never reused: the new one is "General (unassigned)"), and plain workspace MEMBERs/VIEWERs only keep the teams they
are on. Steps:
1. Back up the Render Postgres. Plan a short maintenance window: once `team_members.role` is NOT NULL the old
   instance can no longer insert team rows, so the old and new backend must not overlap. On the prod copy run
   `\d team_members`, `\d board` and `\d workspace_members` first to confirm the constraint names V2 expects.
2. Run `src/main/resources/db/reports/V2_access_diff_report.sql` on a copy of
   production and read who loses access to which boards.
3. Deploy the backend (Flyway runs V2 on startup).
4. Deploy the frontend.
5. Rotate `jwtsecret` on Render so everyone signs in again.
