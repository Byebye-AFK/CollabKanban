# Whiteboard

## Overview
One shared canvas per board. People note tasks down and arrange them, put the board's cards up beside them, add notes,
text and boxes, and join things with arrows. Pushing a task makes a card in To do, and the task then shows where that
card is.

## Interface
Readers of the board may list; only its editors (manager, TEAM_LEADER, MEMBER) may change anything.

| Request | Answer | Notes |
|---|---|---|
| `GET /board/{boardId}/whiteboard` | `{items, limit: 200, shapes, arrows, shapeLimit: 300, arrowLimit: 500}` | items ordered by `position`, shapes and arrows by id |
| `POST /board/{boardId}/whiteboard` `{tasks:[{name, description?, x?, y?}]}` | `{items}` | 1 to 100 tasks, all or nothing; new tasks go last; `x` and `y` come together, without them the server picks free grid slots; 409 past 200 on the board |
| `POST /board/{boardId}/whiteboard/cards` `{cards:[{cardId, x, y}]}` | `{items}` | 1 to 100, all or nothing; the task is named after the card and points at it; 404 card not on this board, 409 already on the whiteboard or past 200 |
| `PATCH /board/{boardId}/whiteboard/layout` `{items?:[{id,x,y}], shapes?:[{id,x,y,width,height}]}` | 204 | 1 to 500 entries in total; the last write wins and no `version` moves; ids that are gone or on another board are skipped; of two entries for one id the later counts |
| `PATCH /whiteboard/{id}` `{name?, description?, position?, version?}` | `Item` | absent or null = unchanged, `""` clears the description; 409 stale version, or new text for a pushed task |
| `DELETE /whiteboard/{id}` | 204 | the card, if any, stays |
| `POST /whiteboard/{id}/push` | `{item, card}` | unassigned card at the end of the lowest-position TODO column; 409 already pushed or no such column |
| `DELETE /board/{boardId}/whiteboard/finished` | `{removed}` | removes tasks whose card is in a DONE column; cards stay |
| `POST /board/{boardId}/whiteboard/shapes` `{shapes:[{kind,x,y,width,height,text?,color?}]}` | `{shapes}` | 1 to 100, all or nothing; colour defaults to YELLOW for a NOTE, else GRAY; 409 past 300 |
| `PATCH /whiteboard/shapes/{id}` `{text?, color?, version?}` | `Shape` | absent or null = unchanged, `""` clears the text; 409 stale version |
| `DELETE /whiteboard/shapes/{id}` | 204 | |
| `POST /board/{boardId}/whiteboard/arrows` `{arrows:[{from:{type,id}, to:{type,id}}]}` | `{arrows}` | 1 to 100, all or nothing; `type` is ITEM or SHAPE; 400 same thing at both ends, 404 an end not on this board, 409 the same from and to already joined, or past 500 |
| `DELETE /whiteboard/arrows/{id}` | 204 | |
| `POST /board/{boardId}/whiteboard/remove` `{items?:[id], shapes?:[id], arrows?:[id]}` | 204 | 1 to 1000 ids in total, a list left out or null is empty; arrows of a removed thing go with it, cards stay; ids that are gone or on another board are skipped |

`Item` = `{id, boardId, name, description, position, x, y, version, createdAt, createdBy: {userId, userName,
avatarPath} | null, card: {cardId, title, columnId, columnName, status} | null}`. `card` null means waiting; `status`
is the card's column type, looked up and never stored.
`Shape` = `{id, boardId, kind: NOTE|TEXT|BOX, x, y, width, height, text, color, version}`; colours are YELLOW, BLUE,
GREEN, PINK, PURPLE, GRAY. `Arrow` = `{id, boardId, from: {type, id}, to: {type, id}}`.

`x`, `y` are whole canvas units from -100000 to 100000 and name the top left corner; widths and heights are 40 to
4000. A task tile is 240 x 96. Text holds up to 2000 characters, newlines kept.

## Files
- `WhiteboardController`, `CanvasController`: thin HTTP layer; `WhiteboardDtos`: request and response shapes.
- `WhiteboardService` (listing, tasks, push), `CardPlacementService`, `LayoutService`, `ShapeService`, `ArrowService`,
  `RemovalService`.
- `WhiteboardGate` (access, board lock, message; documents the lock order), `TaskList` (task limit and positions),
  `CanvasRules` (ranges and request checks), `FreeSlots` (grid places for tasks added without one).

## Tables (`V6__whiteboard.sql`, `V7__whiteboard_canvas.sql`)
- `whiteboard_item`: `board_id` (cascade with the board), `card_id` (unique; set to NULL when the card goes, so the
  task waits again), `created_by` (set to NULL when the account goes), `x`, `y`, `version`.
- `whiteboard_shape`: `board_id` (cascade), kind, geometry, text, colour, `version`.
- `whiteboard_arrow`: `board_id` (cascade), `from_item_id` | `from_shape_id`, `to_item_id` | `to_shape_id` (all
  cascade, so an arrow goes with either end). Exactly one from and one to; unique, nulls counting as equal.

## Invariants
- A task, shape or arrow on a board the caller cannot read answers the same 404 as an unknown id; a card on another
  board is "Card not found" like one that does not exist.
- Every change is authorised, then locked, then made. Add, place, layout, shapes, arrows, push, clear-finished, bulk removal
  and deleting a task or shape lock the board first, which serialises the limits, positions, pushes and duplicate checks,
  and keeps two cascades onto the same arrows apart. Column and board deletion lock it first too. Editing a task or
  shape and deleting an arrow lock only their own row.
- Known exception: account deletion sets `created_by` to NULL on tasks of many boards without locking them. If it and
  another change wait for each other, one of them gets the 409 "try again".
- Arrow ends are locked `FOR SHARE`, so one being deleted is a 404. Placed cards are locked `FOR KEY SHARE`.
- The lock query is the first read of a task or shape in its transaction, so it sees the committed row.
- `x`, `y`, `width`, `height` are written on insert and by `WhiteboardLayoutRepo` only (the entities do not update
  them), so saving an edit never undoes a move, and a move never touches text or `version`.
- The listing reads in one snapshot and in a fixed number of queries.
- A push creates its card through `CardService.createCard`.
- Name and text limits are `Card/TextRules`, shared with cards.

## Side Effects
After commit, one message per request on `/topic/board/{boardId}`: `{"change":"whiteboard"}`, except a push, which
sends createCard's `{"change":"cards"}`. Clients reload both the board and the whiteboard on these messages; a card move
is applied to the board as sent, and reloads the whiteboard only if that card is on it. A request
that changes nothing sends nothing.

Every create request answers with the new things in the order they were asked for; clients rely on it.

## Verification
- `src/test/java/com/collabKanban/Kanban/Whiteboard/` (needs PostgreSQL), `Migration/V6WhiteboardMigrationTest` and
  `Migration/V7WhiteboardCanvasMigrationTest`.
