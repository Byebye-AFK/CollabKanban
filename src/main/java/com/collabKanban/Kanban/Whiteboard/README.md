# Whiteboard

## Overview
One shared list of tasks per board. People note tasks down; pushing one makes a card in To do, and the task then
shows where that card is.

## Interface
Readers of the board may list; only its editors (manager, TEAM_LEADER, MEMBER) may change anything.

| Request | Answer | Notes |
|---|---|---|
| `GET /board/{boardId}/whiteboard` | `{items, limit: 200}` | ordered by `position` |
| `POST /board/{boardId}/whiteboard` `{tasks:[{name, description?}]}` | `{items}` | 1 to 100 tasks, all or nothing; new tasks go last; 409 past 200 on the board |
| `PATCH /whiteboard/{id}` `{name?, description?, position?, version?}` | `Item` | absent or null = unchanged, `""` clears the description; 409 stale version, or new text for a pushed task |
| `DELETE /whiteboard/{id}` | 204 | the card, if any, stays |
| `POST /whiteboard/{id}/push` | `{item, card}` | unassigned card at the end of the lowest-position TODO column; 409 already pushed or no such column |
| `DELETE /board/{boardId}/whiteboard/finished` | `{removed}` | removes tasks whose card is in a DONE column; cards stay |

`Item` = `{id, boardId, name, description, position, version, createdAt, createdBy: {userId, userName, avatarPath} |
null, card: {cardId, title, columnId, columnName, status} | null}`. `card` null means waiting; `status` is the card's
column type, looked up and never stored.

## Table (`V6__whiteboard.sql`)
`whiteboard_item`: `board_id` (cascade with the board), `card_id` (unique; set to NULL when the card goes, so the task
waits again), `created_by` (set to NULL when the account goes), `version`.

## Invariants
- A task on a board the caller cannot read answers the same 404 as an unknown id.
- Lock order: board row, task row, column row. Add, push and clear-finished lock the board, which serialises the
  200 limit, positions and pushes. Column and board deletion lock it first too. Edit and delete lock only their task.
- The lock query is the first read of a task in its transaction, so it sees the committed `card_id`.
- A push creates its card through `CardService.createCard`.
- Name and description limits are `Card/TextRules`, shared with cards.

## Side Effects
After commit, one message per request on `/topic/board/{boardId}`: `{"change":"whiteboard"}`, except a push, which
sends createCard's `{"change":"cards"}`. Clients reload both the board and the whiteboard on any message. Removing
nothing sends nothing.

## Verification
- `src/test/java/com/collabKanban/Kanban/Whiteboard/` (needs PostgreSQL) and `Migration/V6WhiteboardMigrationTest`.
