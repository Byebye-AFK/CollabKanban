# Boards

## Overview
Boards and their columns, spelled `Colum` throughout. The package has the JPA
entities, repositories, and services and controllers for creating and reading
boards, and for creating, reading and deleting columns. A board belongs to a
workspace and to exactly one team (`team_id` is NOT NULL). Columns belong to a board and cards to a
column. Both of those links cascade fully, with orphan removal.

## Interface
- `BoardController` (`@RequestMapping("board")`):
  - `POST /board/create`: body `CreateBoardReq` (`teamId` optional), returns
    `BoardResponse` (with an empty `columns` list). With a `teamId`: manager or
    that team's Team Leader. Without: manager only, and the server creates a
    team named after the board with the creator as its Team Leader.
  - `GET /board/{id}`: returns `BoardResponse`, with nested columns and cards,
    plus `teamName`, `myRole`, `isManager`, `canEdit`, `canManage`.
  - `DELETE /board/{id}`: returns the deleted `BoardResponse`. 404 when the
    board is missing, 403 unless manager or the team's Team Leader.
- `ColumController` (`@RequestMapping("column")`):
  - `POST /column/create`: body `CreateColumReq`, returns `ColumResponse`.
  - `GET /column/{id}`: returns `ColumResponse` with its cards.
  - `DELETE /column/{id}`: returns the deleted column's id, name and position.
- `BoardService`:
  - `createBoard(CreateBoardReq)` (`@Transactional`).
  - `deleteBoard(Long boardId)` (`@Transactional`): `requireCanDeleteBoard`,
    then `deleteBoardUnchecked`: unlink the board from its team and workspace
    and delete it. Columns and cards cascade, and the database removes the
    board's whiteboard tasks. The board row is locked first. Flushed before return.
    `deleteBoardUnchecked(Board)` is also used by team and workspace deletion.
  - `findBoards(Long boardId)` (`@Transactional(readOnly = true)`): load or
    404, `requireBoardReader`, then `toResponse`.
  - `toResponse(Board, boolean viewerIsManager, TeamRole viewerRole)`: maps an
    already-loaded board for a viewer whose facts the caller knows. No access
    check and no query, for callers (such as the workspace listing) that
    already checked access.
- `ColumService`: `createColum(CreateColumReq)`, `deleteColum(Long)`
  (`@Transactional`), `getColum(Long)` (`@Transactional(readOnly = true)`).
- `BoardMapper` (package-private): the single entity-to-response mapping for
  boards, columns and cards, shared by both services.
- `Board` (`@Entity`):
  - `boardId`: IDENTITY.
  - `workspace`: `@ManyToOne` on `workspaceId`, not null.
  - `name`: not null.
  - `position`.
  - `columns`: `@OneToMany(mappedBy="board", cascade=ALL, orphanRemoval=true)`.
  - `team`: `@ManyToOne` on `teamId`, nullable.
- `Colum` (`@Entity`):
  - `columnId`: IDENTITY.
  - `name`: not null.
  - `position`.
  - `board`: `@ManyToOne` on `boardId`, not null.
  - `cards`: `@OneToMany(mappedBy="colum", cascade=ALL, orphanRemoval=true)`.
- `BoardRepo`: `lockBoard(Long)` takes a pessimistic write lock on the
  board row. Otherwise a plain `JpaRepository<Board, Long>`.
- `ColumRepo`:
  - `findByboard(Board)`.
  - `findTop(Board)`: highest non-null position, `ORDER BY c.position DESC
    LIMIT 1`.

## Invariants
- Access, all via `WorkSpace/WorkspaceAccess` using the signed-in caller:
  - `createBoard`: the workspace must exist (404). A given `teamId` must
    exist (404); the caller must be a manager or that team's Team Leader (403
    "Only this team's Team Leaders can create boards in it") and the team must
    be in the same workspace (400). With no team, only a manager (403 "Only
    workspace managers can create a board with a new team").
  - `GET /board/{id}` and `GET /column/{id}`: a manager of the workspace or
    anyone on the board's team (`requireBoardReader`).
  - Column create, delete and type change, cards, kanban mode:
    `requireBoardEditor` (manager, TEAM_LEADER or MEMBER; a VIEWER cannot).
  - Board delete: `requireCanDeleteBoard` (manager or TEAM_LEADER).
- Every lookup uses `findById` and fails with a 404 `ResponseStatusException`
  ("Board not found", "Column not found", "Workspace not found", "Team not
  found"). Controllers return 200 with the body; every failure comes from a
  `ResponseStatusException` in the services.
- Validation: board and column names must be non-blank (400) and are stored
  trimmed. `workspaceId` and `boardId` are required (400).
- Ordering: columns and cards are always returned sorted by `position`, nulls
  last, then by id. `BoardResponse.position` and `ColumResponse.position` are
  filled.
- Card mapping includes `assignedTo` (null for an unassigned card) and
  `version` (the card's `@Version`, echoed by the client on move).
- Positions:
  - A new column uses the client's `position` when it is sent. Otherwise it
    gets the board's highest position + 1000, or 1000 for an empty board.
    `createColum` locks the board row before that read, so two creates on
    the same board cannot store the same next position.
  - A board's position is copied from the request.
- `createColum` returns the saved entity, so `columnId` is set.
- The team is optional, and `teamId` is null in the response for a board with
  no team.
- `Board` and `Colum` have no `@Version`, so they have no optimistic locking.

## Side Effects
- `createBoard` inserts a `Board` row and `createColum` inserts a `Colum` row.
- `deleteBoard` deletes the board. Cascade plus orphan removal delete its
  columns and their cards. The board is removed from its team and workspace
  collections first.
- `deleteColum` deletes the column, and cascade plus orphan removal delete its
  cards.
- Removing a `Board` cascades to its columns and from them to their cards.
- Creating or deleting a column publishes `BoardChangedEvent(boardId, "cards")`
  (column type and Kanban mode publish their own), which
  `BoardChangeBroadcaster` sends to `/topic/board/{boardId}` after commit.
- `deleteColum` locks the board row and then the column row before reading its
  cards; their whiteboard tasks return to waiting.

## Verification
- Unit tests (Mockito, no Spring context): `src/test/java/com/collabKanban/Kanban/Boards/`.
- Run: `mvn test` (from the repository root)
