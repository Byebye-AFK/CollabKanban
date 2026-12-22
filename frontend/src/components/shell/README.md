# shell

## Overview
The signed-in application frame: the main panel with a slide-over sidebar drawer and the logo button that toggles it, the page header with breadcrumb, the shared stroke icon set (including column status icons), and the deterministic name→colour palette. Every signed-in page, the board included, renders inside `AppShell`.

## Interface
- `AppShell` (default export) `{ children, onNavigate, onOpenBoard, ...sidebarProps }` — owns whether the drawer is open; renders `<Sidebar>` (as `#app-sidebar`), a backdrop while open, `SidebarLogo`, and `<main className="app-main">`; imports `styles/shell.css` [AppShell.jsx:AppShell]
- `SidebarLogo` (default export, forwards ref) `{ isOpen, controls, onToggle }` — the one fixed CollabKanban logo button (mark + text) at the top left, above the drawer; accessible name "CollabKanban, open sidebar" / "CollabKanban, close sidebar", `aria-expanded`, `aria-controls="app-sidebar"` [SidebarLogo.jsx]
- `Sidebar` (default export, forwards ref to its `<nav>`) `{ id, active = 'dashboard', collapsed, user, workspaces = [], activeBoardId, onNavigate, onOpenBoard }` [Sidebar.jsx:Sidebar]
- `NAV` — nav table: `dashboard`, `starred` (top level), `boards`, `teams`, `graph`, `workspaces` (group `'Workspace'`) [Sidebar.jsx:NAV]
- `PageHeader` (default export) `{ crumbs = [], children }` — crumbs are `string | {label, onClick?}`; last crumb is the current page. The right side holds `children`, `ThemeToggle`, then `ProfileMenu`; at 760px and below a signed-in user gets the theme switch inside that menu instead [PageHeader.jsx:PageHeader]
- `Icon` `{ paths, size = 16, stroke = 1.7, children, ...svgProps }` and `GLYPHS` (path data keyed by nav id plus `signout`) [icons.jsx:Icon, GLYPHS]
- Named icons: `SearchIcon`, `Chevron`, `ChevronDown`, `SidebarIcon` (alias `CollapseIcon`), `CloseIcon`, `PlusIcon`, `MoreIcon`, `SortIcon` (alias `FilterIcon`), `DisplayIcon`, `BoardIcon`, `GroupIcon`, `GridIcon`, `ListIcon`, `StarIcon({filled})`, `TrashIcon`, `EyeOffIcon`, `EyeIcon`, `RefreshIcon`, `CheckIcon`, `CopyIcon`, `InviteIcon`, `WarnIcon`, `ArrowLeftIcon`, `UnassignedIcon` [icons.jsx]
- `StatusIcon` `{ status = STATUS.TODO, size = 14, className }` — glyph per `STATUS` from `src/api/boardStatus.js`, coloured by `--status-*` tokens, exposes `data-status` [icons.jsx:StatusIcon]
- `PALETTE` (six hex hues), `colorFor(name)`, `initials(name)` [palette.js]

## Invariants
- `colorFor` is a deterministic string hash into `PALETTE`, so a name keeps its hue across sorting/filtering [palette.js:colorFor]
- `initials` returns at most two upper-case letters [palette.js:initials]
- `StatusIcon` falls back to the TODO colour for unknown statuses [icons.jsx:StatusIcon]
- Collapsed sidebar is `aria-hidden` and `inert` [Sidebar.jsx:Sidebar]
- The drawer starts closed and overlays the page; the page never shifts when it opens [AppShell.jsx, shell.css]
- The drawer has no brand row of its own (it reserves the top space for the logo); `.app-header` pads its left by `--logo-w` so breadcrumbs are never covered [Sidebar.jsx, shell.css]
- On devices with `(hover: hover) and (pointer: fine)`, resting the mouse in the 16px left-edge strip for 150 ms opens the drawer without moving focus; leaving the sidebar (logo and menus/dialogs opened from it count as inside) for 300 ms closes it, whichever way it was opened; none of this applies on touch [src/hooks/useEdgeHover.js]
- It closes on the backdrop, Escape (focus returns to the logo), a touch swipe left, or any nav/board click, which still calls `onNavigate` / `onOpenBoard` [AppShell.jsx:AppShell]
- A touch swipe right opens it only when it starts within `EDGE_ZONE_PX` of the left edge, so board columns still scroll; mouse and trackpad never swipe [src/hooks/useSwipe.js:classifySwipe]
- Only the workspace containing `activeBoardId` starts expanded in "Your workspaces"; the group is omitted when `workspaces` is empty [Sidebar.jsx:Sidebar, WorkspaceTree]
- New boards are created at `position: boards.length`; the cached workspace is updated (new board + joined team members) **before** opening, and the board auto-opens only when no member add failed — otherwise `{ failed, open }` is returned to `CreateBoardModal` [Sidebar.jsx:WorkspaceTree.handleCreate]
- Nav and Settings clicks call `onNavigate(id)`; board clicks call `onOpenBoard(boardId, workspace, boardName)` [Sidebar.jsx]

## Side Effects
- `WorkspaceTree.handleCreate` calls `createBoard` (`POST /board/create`, `src/api/boardApi.js`) and `addTeamMembers` (`POST /team/addMember` per user, `src/api/teamsApi.js`), then swaps the updated workspace into the module-level `/workspace/mine` cache via `cacheWorkspace` (`src/api/dashboardApi.js`) [Sidebar.jsx:WorkspaceTree]
- `AppShell` imports global stylesheet `styles/shell.css`, stores the open state in `sessionStorage` key `ck.sidebarOpen` (failures ignored), and listens for `keydown` (while open), `touchstart`/`touchend` (useSwipe) and `mousemove`/`mouseout`/`mouseleave` (useEdgeHover, mouse devices only, with open/close timers cleared on unmount) on `document` [AppShell.jsx, useSwipe.js, useEdgeHover.js]
- `PageHeader`, `icons.jsx`, `palette.js`: none.

## Verification
- Run: `npm test -- src/components/shell` (from `frontend/`)
