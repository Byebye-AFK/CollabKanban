# whiteboard

## Overview

The board's whiteboard: a full-screen canvas of tasks, Kanban cards, sticky
notes, text, boxes and arrows. `BoardPage` opens `BoardCanvas` from its
Whiteboard button and passes it what `useWhiteboard` returns. State and
behaviour live in the canvas hooks ([hooks](../../hooks/README.md)); the styles
are in `styles/whiteboard.css`.

## Interface

- `BoardCanvas` (default) `{ whiteboard, board, canEdit, people, isLive, onClose, onPushed, onEditCard, onReloadBoard }`
- Drawing: `Stage`, `World`, `Arrows` with `ArrowLines`, `Shape`, `TaskTile`,
  `TaskForm`, `DetailsDialog`
- Around it: `CanvasHeader`, `Toolbar`, `Notices` with `SelectionBar`,
  `AddBox`, `ZoomControls`, `CardPicker`, `CardDialog`
- Pure modules: `geometry.js` (view, fit, marquee, arrow ends, free spots, the
  server's ranges), `objects.js` (items, shapes and arrows as keyed objects),
  `history.js` (undo stacks), `replay.js` (undo or redo one entry), `cards.js`

## Using it

| To | Do |
|---|---|
| Pan | drag empty space, scroll, hold Space and drag, one finger |
| Zoom | Ctrl or ⌘ and scroll, pinch, the + and - buttons, Fit |
| Place a note, text or box | pick the tool, then tap (or press Enter) |
| Type in one | double-click, tap twice or Enter; leaving, Escape or Ctrl or ⌘ + Enter saves, Discard drops it |
| Connect | Arrow tool, then drag or pick one end and the other |
| Select | click, Shift+click, Shift+drag for an area, Ctrl or ⌘ + A, Space on a focused object |
| Select by touch | Select several, then tap things or drag across an area |
| Read in full | select one and press Details (viewers: also tap twice or Enter); a selected long note scrolls |
| Move or resize | drag, or arrow keys (Shift for 10); Alt + arrows resizes a shape |
| Delete | Delete or Backspace |
| Undo, redo | Ctrl or ⌘ + Z, with Shift to redo |
| Back out | Escape: the tool, then the editor, then the selection, then the canvas |

## Invariants

- Draw order, bottom first: boxes, arrows, notes and text, tasks.
- Task tiles are 240 x 96 canvas units (`geometry.js:TILE`).
- A drag or resize is sent once, when it ends. What is being dragged ignores
  refetches until then.
- Edits of one object are sent one at a time and the version is read when each
  is sent (`useWriteTurns`). Words still carry the version they were typed
  against, so somebody else's change refuses them.
- Removing several things is one bulk request; arrows of a removed object are
  left to the server.
- Panning changes only the transform around `World`; tiles, shapes and arrows
  are memoised, and pointer moves are drawn at most once per frame.
- Closing asks before dropping a changed task, and stays open if text fails
  to save.
- A refetch never clears the add box or an open editor, nor moves focus. What
  is removed while being edited stays until its editor closes.
- A panel message goes on the next successful action, or when its task changes
  (moving it is not a change) or goes.
- Deleting a tile takes a second click; a card taken off stays on the board.
- Undo covers this person's moves, resizes, creates, deletes and edits, not
  pushing. An undo that no longer fits, because someone else changed things, is
  reported and dropped. What comes back has a new id. History ends when the
  canvas closes.
- Viewers pan, zoom and open cards; they get no editing controls.
- The card and picker dialogs are siblings of the canvas in the React tree, so
  their key events do not reach it.
