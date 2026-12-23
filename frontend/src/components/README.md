# components

## Overview
React components for the CollabKanban frontend. Direct files are the Kanban stage (`KanbanBoard` → `KanbanColumn` → `TaskCard`), the `Whiteboard` above it, the card and column dialogs, the shared `Avatar`, and the signed-out `LoginModal`. Subdirectories group the app shell, shared UI primitives, board add-ons, library lists, dashboard sections and team dialogs. Components stay thin: data and writes arrive as props/callbacks (board state lives in `src/hooks/useBoard.js`), with `LoginModal`, `profile/EditProfileModal` and `shell/Sidebar` the only components that call `src/api/*` network functions directly.

## Interface
- `Avatar` (default) `{ name, src = null, size = 20, decorative = false }` — the picture at `src` (absolute URL), else an initials disc coloured by `colorFor(name)` (also when the image fails to load, until `src` changes); returns `null` without a name [Avatar.jsx:Avatar]
- `KanbanBoard` (default) `{ board, columns, hiddenColumns, query, showDescriptions, createColumnOpen, onCreateColumnOpen, onAddColumn, onAddCard, onDeleteCard, onDeleteColumn, onHideColumn, onShowColumn, onMoveCard, onEditCard, onReloadBoard, people, readOnly }` — cards open for editing only when `onEditCard` is given [KanbanBoard.jsx:KanbanBoard]
- `KanbanColumn` (default) `{ column, columnIndex, boardName, query, drag, landedCardId, showDescription, onAddCard, onDeleteCard, onDeleteColumn, onHideColumn, onMoveCard, onDragStart, onDragEnd, onOpenCard, people }` — includes internal `ColumnMenu` (Hide / Delete) [KanbanColumn.jsx:KanbanColumn, ColumnMenu]
- `TaskCard` (default) `{ card, columnId, status, cardKey, query, landed, showDescription, onDelete, onOpen, onDragStart, onDragEnd }` — with `onOpen`, a click or Enter on the card calls `onOpen(cardId)` [TaskCard.jsx:TaskCard]
- `CardModal` (default) `{ card?, columnId, columnName, status, people, readOnly, onSubmit, onReload, onClose }` — creates (`onSubmit({ title, description, columnId, assignedTo? })`) or, with `card`, edits (`onSubmit(cardId, changedFields + version)`); read-only for viewers [CardModal.jsx:CardModal]
- `Whiteboard` (default) `{ boardId, whiteboard, canEdit, onPushed }` — the board's task list: quick add and paste, push to To do, edit, delete, Clear finished; `whiteboard` is what `useWhiteboard` returns [Whiteboard.jsx:Whiteboard]
- `CreateColumnModal` (default) `{ onSubmit, onClose }` — `onSubmit(name)`; offers `SUGGESTIONS` (Backlog, Todo, In Progress, In Review, Done, Canceled) [CreateColumnModal.jsx:CreateColumnModal, SUGGESTIONS]
- `LoginModal` (default) `{ onClose, onLogin }` — login / signup modes plus Google sign-in; `onLogin(user)` on success [LoginModal.jsx:LoginModal]
- Subdirectories:
  - [board](./board/README.md) — members popover, Display menu, Hidden columns panel, Create board dialog
  - [boards](./boards/README.md) — Boards library row and progress ring
  - [dashboard](./dashboard/README.md) — stat row, force-directed graph, workspace table
  - [onboarding](./onboarding/README.md) — the first-time guide
  - [library](./library/README.md) — grouped/flat grid, skeleton, toolbar shared by Boards and Teams
  - `profile/` — `ProfileMenu` (last item in `PageHeader`; renders nothing without a user) and `EditProfileModal` (name and picture, saved only on Save, each part on its own). Both read `src/context/profileContext.js`, provided once by `App`; `useLivePerson()` there makes lists show your latest name and picture
  - [shell](./shell/README.md) — `AppShell`, `Sidebar`, `PageHeader`, icons, palette
  - [teams](./teams/README.md) — team row, create/add-members dialogs, `PeoplePicker`
  - [ui](./ui/README.md) — `Modal`, `GooeyInput`, `EncryptedText`

## Invariants
- Drag payload is JSON in `dataTransfer` `text/plain`: `{ cardId, sourceColumnId, cardPosition }`; drop targets ignore payloads without `cardId` or that fail to parse [TaskCard.jsx:handleDragStart, KanbanColumn.jsx:handleDrop]
- Drop targets are the gaps between cards; the top/bottom half of a card targets the gap above/below. Slots adjacent to the dragged card are no-ops, and same-column moves shift the target index down by one when moving below the source [KanbanColumn.jsx:isNoop, allowDropOnCard, handleDrop]
- Search filtering is display-only: slot indices stay anchored to the full `column.cards` list so moves made while searching land correctly [KanbanColumn.jsx:visible]
- `onMoveCard(cardId, sourceColumnId, targetColumnId, targetIndex)` is wrapped by `KanbanBoard` to flag the "just landed" card for `LANDED_MS = 700`; the flag clears early if the move rejects [KanbanBoard.jsx:handleMoveCard]
- `KanbanBoard` shows an empty-board state (with "Create first column") when `board.columns` is empty, and a "No columns in this view" state when the filtered `columns` prop is empty [KanbanBoard.jsx:KanbanBoard]
- Card delete is two-step: first click arms for `CONFIRM_MS = 2400`, second click calls `onDelete(cardId, columnId)`; leaving the card disarms [TaskCard.jsx:handleDeleteClick]
- Column delete requires `window.confirm` [KanbanColumn.jsx:ColumnMenu]
- Optimistic cards (`card._isOptimistic`) render with `is-pending` [TaskCard.jsx:className]
- Card and column dialogs require a trimmed non-empty title/name, stay open and show `err.message` on rejection; `CardModal` submits on ⌘/Ctrl-Enter; `CreateColumnModal` submits on Enter [CardModal.jsx:handleSubmit, handleKeyDown, CreateColumnModal.jsx:handleSubmit]
- An edit sends only the fields that differ from the card it started from. A live refetch never changes what is typed; on a 409 the text is kept and "Load the latest" is offered [CardModal.jsx:changesTo, loadLatest]
- A live refetch never clears the whiteboard's add box or an open edit form, nor moves focus; a task removed while being edited keeps its place until the form closes [Whiteboard.jsx:Whiteboard]
- Names and titles are sent with tabs and other control characters as single spaces [whiteboardApi.js:cleanLine]
- While an edit draft has changes the other Edit buttons are disabled. A panel message can be dismissed, and goes on the next successful action or when its task changes or goes [Whiteboard.jsx:Whiteboard]
- Whiteboard delete is two-step, like card delete [Whiteboard.jsx:Task]
- `LoginModal` requires email + password (and name in signup); closes on Escape or backdrop click [LoginModal.jsx:valid, LoginModal]

## Side Effects
- `LoginModal` calls `login` (`POST /user/login`), `signUp` (`POST /user/add` then login) and `signInWithGoogle` (sets `window.location.href` to `/oauth2/authorization/google`) from `src/api/authApi.js`; successful login persists `jwt_token` / `kanban_user` in `localStorage` there [LoginModal.jsx:handleSubmit]
- `LoginModal` adds a `window` `keydown` listener; `ColumnMenu` uses `useDismiss` (`document` listeners while open) [LoginModal.jsx, KanbanColumn.jsx:ColumnMenu]
- `KanbanBoard` and `TaskCard` use `setTimeout` timers for landed / confirm states [KanbanBoard.jsx, TaskCard.jsx]
- `LoginModal` imports `./LoginModal.css`.
- Board/column/card writes are not made here; they go through the callbacks (wired to `useBoard` and `src/api/boardApi.js`).

## Verification
- Run: `npm test -- src/components` (from `frontend/`); the direct files here have no tests yet, so full-suite `npm test` is the broader check
