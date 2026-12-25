# hooks

## Overview

Custom React hooks shared by the CollabKanban frontend pages and components.
`useBoard` holds the state of one open board: it loads the board over REST,
applies optimistic writes and other people's card moves, and refetches when the
STOMP socket reports any other change. `useWhiteboard` holds that board's whiteboard, and a set of
smaller hooks drive the canvas that shows it. `useBoardTeam` works out a board's team from data the workspace
payload already holds. The other hooks handle UI behavior: dismissing
popovers, rail navigation for the library pages, scroll-spy for dashboard
sections, and a text "decrypt" animation.

The hooks stay thin. REST, socket, and derivation logic lives in
[`../api/`](../api/README.md), and each hook calls into it.

## Interface

- `useBoard()` [useBoard.js:useBoard] takes no arguments. It returns
  `{ board, loading, error, isLive, loadBoard, connectBoardSocket, disconnectBoardSocket, addColumn, addCard, moveCard, deleteCard, deleteColumn, editCard, changeColumnType, setKanbanMode }`.
  - `loadBoard(boardId, { silent })` [useBoard.js:loadBoard] fetches the board,
    stores it with columns and cards sorted by `position` and resolves to it.
    A silent load shows no loading state and keeps the board if it fails.
  - `editCard(cardId, changes)` [useBoard.js:editCard] sends
    `PATCH /card/{id}` and merges the saved card in; on a 409 it refetches.
  - `connectBoardSocket(boardId, onChange)` / `disconnectBoardSocket()`
    [useBoard.js:connectBoardSocket, disconnectBoardSocket] subscribe to and
    unsubscribe from the live updates for one board. `onChange(boardId)` hears
    every message; for a card move it is `onChange(boardId, move)`.
  - `addColumn(boardId, name)` [useBoard.js:addColumn],
    `addCard(payload)` [useBoard.js:addCard] (payload has `columnId`, `title`,
    and optionally `description` and `assignedToUserId`),
    `moveCard(cardId, sourceColumnId, targetColumnId, targetIndex, dragVersion)`
    [useBoard.js:moveCard], `deleteCard(cardId, columnId)`
    [useBoard.js:deleteCard], and `deleteColumn(columnId)`
    [useBoard.js:deleteColumn] all return Promises that reject with the API
    error after the optimistic change has been rolled back.
- `useWhiteboard(boardId)` [useWhiteboard.js:useWhiteboard] returns
  `{ items, shapes, arrows, limit, shapeLimit, arrowLimit, available, supported, settled, pushing, refresh, refreshForCard, move, push, add, addCards, update, remove, clearFinished, addShapes, updateShape, removeShape, removeMany, addArrows, removeArrow }`.
  - `available` is false until a load with `shapes` works, so an older backend
    has no canvas; `supported` says it has a whiteboard at all.
  - It opens no socket: the page's `onChange` for `connectBoardSocket` calls
    `refreshForCard(cardId)` for a card move and `refresh` otherwise.
    `refreshForCard` fetches only if that card is on the whiteboard, or the
    last fetch has not been answered. Late answers for another board, and answers asked
    before something newer, are dropped. Every write is followed by a refetch,
    and `push` sends a task only once while in flight.
  - `move(layout)` shows at once, is laid over refetches until the server has
    it, and is lifted off again if refused. Moves are sent one at a time, and one
    with no answer in `LAYOUT_TIMEOUT_MS = 10000` is given up.
  - `removeMany({ items, shapes, arrows })` sends the bulk removal in chunks of
    1000 and fetches once.
  - The pure changes to its data are in `whiteboardData.js`.
- The canvas hooks, used by
  [components/whiteboard](../components/whiteboard/README.md):
  - `useCanvasModel` holds the open canvas (selection, tool, editors, dialogs);
    `useCanvasControls` connects the keyboard and pointer to it.
  - `useCanvasActions` makes the writes and records them for
    `useCanvasHistory` (undo and redo).
  - `useCanvasGestures` (pan, pinch, drag, resize, marquee, arrows),
    `useCanvasKeys`, `useViewport` (pan, zoom, fit) and `useNudge` (arrow keys,
    saved after `NUDGE_PAUSE_MS = 500`).
  - `useWriteTurns` (one write at a time per object), `useDoubleTap`,
    `useFrame` (one draw per frame) and `useStable`.
  - `useTaskEditor`, `useShapeEditor` (drafts that refetches never replace),
    `useCanvasMessage`, `useRefocus` and `useDialogFocus`.
- `useBoardTeam(workspace, teamId)` [useBoardTeam.js:useBoardTeam] returns
  `{ team, canManage, addMembers, removeMember }`. `removeMember(userId)` takes
  the person off the local team once the server agrees or says they were already
  off it (404), else rejects. Both also update the cached workspace. `addMembers(userIds)` resolves to
  `{ added: number[], failed: { userId, message }[] }`, the shape that
  [api/teamsApi.js:addTeamMembers] returns.
- `useGuide(part, user, isReady)` [useGuide.js:useGuide] opens a part of the
  first-time guide once per user and returns `{ isOpen, open, close }`.
- `useTheme()` [useTheme.js:useTheme] returns `{ theme, isDark, toggleTheme }`,
  in step across every component and open tab.
- `useDecryptTree(ref, isActive)` [useDecryptTree.js:useDecryptTree] returns
  nothing. It animates every text node under `ref.current`.
- `revealedCountAt(elapsedMs, length)` [useDecryptTree.js:revealedCountAt] is
  a pure helper. It returns how many characters have been revealed after
  `elapsedMs`. The time per character is
  `min(REVEAL_STEP_MS = 30, MAX_REVEAL_MS = 1200 / length)`.
- `useDismiss(ref, isOpen, onDismiss)` [useDismiss.js:useDismiss] returns
  nothing. It calls `onDismiss` on Escape or on a pointer press outside `ref`.
- `useRailNavigate(self, onNavigate)` [useRailNavigate.js:useRailNavigate]
  returns `{ navigate, toast }`. It is used by the library pages (Boards and
  Teams).
- `useSwipe({ isOpen, onOpen, onClose })` [useSwipe.js:useSwipe] listens for
  touch swipes on `document` and calls `onOpen` / `onClose`. The decision is
  the pure `classifySwipe({ dx, dy, dt, startX, isOpen })`, which returns
  `'open'`, `'close'` or `null` [useSwipe.js:classifySwipe]. Thresholds are
  exported: `EDGE_ZONE_PX`, `MIN_SWIPE_PX`, `MAX_SWIPE_MS`.
- `useScrollSpy(containerRef, sections, enabled = true)`
  [useScrollSpy.js:useScrollSpy] returns the active section id, or `null`.
  This is the module's only **default** export. All the other hooks are named
  exports.

## Invariants

- **Immutable board updates.** Every `setBoard` call in `useBoard` builds new
  `board`, `columns`, and `cards` objects or arrays. It never edits the
  current state. [useBoard.js:addColumn, addCard, moveCard, deleteCard, deleteColumn]
- **Optimistic placeholders are marked.** Placeholder columns and cards carry
  `_isOptimistic: true` and temporary ids (`temp-col-<ts>`, `temp-card-<ts>`).
  When the server replies, the placeholder is replaced by the created entity.
  When the request fails, the placeholder is removed.
  [useBoard.js:addColumn, addCard]
- **Rollback on failure.** A failed `deleteColumn` restores the board as it
  was before and reloads; a failed `deleteCard` puts back only that card. Both
  rethrow, and `BoardPage` shows why. [useBoard.js:deleteCard, deleteColumn]
- **Deletes wait for moves.** A column or card goes from the screen at once,
  but `deleteColumn` sends only after every unanswered move on the board is
  settled, and `deleteCard` after the card's own. If a card's move was refused,
  its delete is not sent. A column is not deleted if a fresh GET shows that a
  card whose move failed is still in it, the GET fails, or a move got no
  answer, since the server may still make it.
  [useBoard.js:deleteCard, deleteColumn, cardQueue.js:movesSettled]
- **A refused move puts back only its card**, at the newest place the server
  is known to hold it, then reloads and rethrows. `BoardPage` shows the
  server's message (on a 409, that someone else changed the card first).
  A card shown at a higher version is never replaced, and a saved edit counts
  as known. [useBoard.js:moveCard, cardMoves.js:putBack]
- **A drop carries the version the drag began with** (`moveCard`'s fifth
  argument), so a change by someone else during the drag is refused rather
  than overwritten. The card is moved from wherever it is by then.
  [components/TaskCard.jsx, useBoard.js:moveCard]
- **Writes to one card are sent one at a time** (moves, edits, delete), each
  with the version the one before it produced. If a move is refused, those
  waiting are never sent; a failed edit holds nothing back, and an edit is
  carried only past our own changes, so someone else's still conflicts. While a
  later drop waits, our earlier move's answer or echo only raises the card's
  version. [cardQueue.js]
- **The queue is shared by the whole app**, so it outlives a board view. Nothing
  waiting is sent once the person who made it has signed out. The browser asks
  before closing while a move is unanswered. [cardQueue.js, useBoard.js:asSignedIn]
- **A move not answered in `MOVE_TIMEOUT_MS = 10000`** is aborted and treated as
  failed, with a reload, since the server may have applied it.
  [useBoard.js:sendMove]
- **The answer to a move is applied like a message** (the whole card). A server
  that sends no `columnId` only updates the version. [useBoard.js:takeMove]
- **Move positions are spaced 1000 apart.** A card moved into an empty column
  gets `1000`. At index 0 it gets the first card's position minus `1000`. At
  the end it gets the last card's position plus `1000`. Between two cards it
  gets `Math.floor` of the midpoint. New columns get the highest column
  position plus `1000`. [useBoard.js:moveCard, addColumn]
- **The socket only receives.** Writes always go over REST. A successful move
  does not refetch.
- **Card moves are applied as sent.** A message with `cardId`, `columnId`,
  `position` and `version` is put on the board by `cardMoves.js:applyMove`. A
  version already held is ignored, the next one applies with no refetch, and a
  skipped one applies and also refetches silently. An unknown card or column,
  no board, missing fields, any other message, or a resync when the
  connection opens or reopens refetches. The newest move of each card is laid over later GET answers and
  rollback snapshots that are older than it (`replayMoves`), and a REST answer
  never lowers a card's version. [useBoard.js:connectBoardSocket, withMoves]
- **A failed silent load is owed.** The next message of any kind, a card move
  included, loads the board again. [useBoard.js:loadBoard]
- **Refetches never fight our own writes.** A board fetched while a write is
  in flight, or asked before one was answered, is set aside and fetched again,
  so an optimistic card is never doubled or lost. Older answers are dropped,
  and a silent load for a board since left does nothing. A failed write is
  undone only if the board is still current, then refetched.
  [useBoard.js:loadBoard, write]
  [useBoard.js:connectBoardSocket, moveCard]
- **Calling `connectBoardSocket` twice is safe.** If `boardId` is falsy or
  equals the board already subscribed, the call does nothing. Switching to a
  different board unsubscribes from the old one first.
  [useBoard.js:connectBoardSocket]
- **Team additions reset with the workspace.** Members added locally are
  stored against the `workspace` object they were made on. When a different
  `workspace` reference is passed in, they are dropped without running an
  effect. [useBoardTeam.js:useBoardTeam]
- **Who can manage a team.** `canManage` is true only if a team was resolved
  and `canManageTeam(team)` (the team's `capabilities.canManageTeam` flag) is true.
  [useBoardTeam.js:useBoardTeam, api/teamsApi.js:canManageTeam]
- **Only confirmed members are added.** `addMembers` adds to local state only
  the people whose ids appear in `result.added`, taken from
  `team.workspacePeople`. [useBoardTeam.js:addMembers]
- **When the decrypt animation runs.** `useDecryptTree` does nothing when
  `isActive` is false, when `ref.current` is missing, when
  `prefersReducedMotion()` returns true, or when the subtree has no non-blank
  text. Elements matching `[data-no-decrypt]`, and everything inside them,
  are skipped. [useDecryptTree.js:useDecryptTree, collectEntries, SKIP_SELECTOR]
- **React keeps ownership of text nodes.** The animation stops tracking a
  text node if React has disconnected or rewritten it. On cleanup it restores
  the original text of any node that is still scrambled.
  [useDecryptTree.js:useDecryptTree]
- **Listeners only while open.** `useDismiss` attaches its listeners only
  while `isOpen` is true. [useDismiss.js:useDismiss]
- **Rail routing.** In `useRailNavigate`, navigating to `self` does nothing.
  Ids in `ROUTABLE` (`dashboard`, `boards`, `starred`, `teams`, `graph`,
  `workspaces`) are forwarded to `onNavigate`. Any other id sets a
  "`<Id>` is coming next" toast. [useRailNavigate.js:ROUTABLE, navigate]
- **Scroll-spy measures against the container.** Sections are measured from
  the container's top plus `READING_LINE_OFFSET = 110` px, not from the
  viewport. When the container is within `BOTTOM_EPSILON = 4` px of the end,
  the last section becomes active. `sections` must be listed in document
  order. [useScrollSpy.js:useScrollSpy]

## Side Effects

- **Network (REST).** All calls go through [api/boardApi.js](../api/boardApi.js):
  - `getBoard` calls `GET /board/{id}`.
  - `createColumn` calls `POST /column/create`.
  - `deleteColumn` calls `DELETE /column/{id}`.
  - `createCard` calls `POST /card/create`.
  - `moveCard` calls `PUT /card/move/{id}`. It sends the version the card had
    when the drag began and applies the card in the response.
  - `deleteCard` calls `DELETE /card/{id}`.

  [useBoard.js:useBoard]
- **Network (REST).** `useWhiteboard` goes through
  [api/whiteboardApi.js](../api/whiteboardApi.js).
- **Network (REST).** `addMembers` calls `addTeamMembers`, which sends one
  `POST /team/addMember` per user id.
  [useBoardTeam.js:addMembers, api/teamsApi.js:addTeamMembers]
- **WebSocket subscriptions.** `subscribeToConnection(setIsLive)` runs on
  mount and its unsubscribe runs on unmount.
  `subscribeToBoard(boardId, { onMessage, onResync })` subscribes to
  `/topic/board/{boardId}` on the shared STOMP client.
  [useBoard.js:useBoard, connectBoardSocket, api/socket.js:subscribeToBoard, subscribeToConnection]
- **Console output.** `deleteColumn` calls
  `console.log("Delete Column hook called", columnId)` every time it runs.
  [useBoard.js:deleteColumn]
- **DOM changes.** `useDecryptTree` writes `nodeValue` directly on text nodes.
  While the animation runs it sets `aria-busy="true"` on the root and removes
  it when done. It uses `setInterval` with `TICK_MS = 40`.
  [useDecryptTree.js:useDecryptTree]
- **Global listeners.** `useDismiss` adds `pointerdown` and `keydown`
  listeners on `document` and removes them on cleanup.
  [useDismiss.js:useDismiss]
- **Global listeners.** `useScrollSpy` adds a passive `scroll` listener on the
  container and a `resize` listener on `window`. Measurements are batched
  through `requestAnimationFrame`, and any pending frame is cancelled on
  cleanup. [useScrollSpy.js:useScrollSpy]
- **Timers.** `useRailNavigate` clears its toast after `TOAST_MS = 2200` ms
  using `setTimeout`, and clears the timer on cleanup.
  [useRailNavigate.js:useRailNavigate]

## Verification

- Run from `frontend/`: `npm test -- src/hooks`
- Tests live in `__tests__/`: `useBoard.test.jsx`, `useBoardTeam.test.jsx`,
  and `useDecryptTree.test.jsx`. `useDismiss`, `useRailNavigate`, and
  `useScrollSpy` have no tests in this directory.
