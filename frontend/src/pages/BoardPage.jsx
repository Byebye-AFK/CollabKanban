import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useBoard } from '../hooks/useBoard'
import { useWhiteboard } from '../hooks/useWhiteboard'
import BoardCanvas from '../components/whiteboard/BoardCanvas'
import { useBoardTeam } from '../hooks/useBoardTeam'
import AppShell from '../components/shell/AppShell'
import PageHeader from '../components/shell/PageHeader'
import GooeyInput from '../components/ui/GooeyInput'
import { BoardIcon, GridIcon, InviteIcon, PlusIcon, RefreshIcon, TrashIcon, WarnIcon } from '../components/shell/icons'
import KanbanBoard from '../components/KanbanBoard'
import BoardMembers from '../components/board/BoardMembers'
import DisplayMenu from '../components/board/DisplayMenu'
import GuideTour from '../components/onboarding/GuideTour'
import { boardSteps } from '../components/onboarding/steps'
import { useGuide } from '../hooks/useGuide'
import KanbanModeToggle from '../components/board/KanbanModeToggle'
import AddTeamMembersModal from '../components/teams/AddTeamMembersModal'
import { deleteBoard } from '../api/boardApi'
import { assignablePeople } from '../api/teamsApi'
import ShareDialog from '../components/invites/ShareDialog'
import { canEditBoard, canManageBoard, canShareBoard, REASONS } from '../api/capabilities'
import { getCachedWorkspaces, forgetBoard, forgetVisit } from '../api/dashboardApi'
import { BOARD_VIEWS, filterColumnsByView } from '../api/boardStatus'
import { getHidden, toggleHidden, partitionColumns, getDisplay, setDisplay } from '../api/boardPrefsApi'
import { useRailNavigate } from '../hooks/useRailNavigate'
import '../styles/board.css'

/**
 * BoardPage — one board, laid out like a Linear project board.
 *
 * Breadcrumb header, a row of view tabs (All cards / Active / Backlog),
 * a Filter / Display toolbar, then the columns with a "Hidden columns"
 * panel at the right. Views, hidden columns and Display options are
 * this browser's preferences (boardPrefsApi); the board itself comes
 * from useBoard, live over the socket.
 */

/** Matches across every card on the board, for the toolbar's count. */
function countMatches(columns, query) {
  const q = query.trim().toLowerCase()
  if (!q) return null
  const hits = columns.reduce((n, col) =>
    n + (col.cards ?? []).filter(c =>
      (c.title ?? '').toLowerCase().includes(q) ||
      (c.description ?? '').toLowerCase().includes(q)
    ).length, 0)
  return `${hits} ${hits === 1 ? 'match' : 'matches'}`
}

export default function BoardPage({
  boardId,
  boardName,
  workspace,
  user,
  onBack,
  backLabel,
  onOpenBoard,
  onNavigate,
}) {
  const {
    board: loadedBoard,
    loading,
    error,
    isLive,
    loadBoard,
    connectBoardSocket,
    disconnectBoardSocket,
    addColumn,
    addCard,
    moveCard,
    deleteCard,
    deleteColumn,
    editCard,
    changeColumnType,
    setKanbanMode,
  } = useBoard()
  // Switching boards leaves the last one loaded until the next answers. It is
  // never shown or acted on, so what is named here is what an action hits.
  const board = loadedBoard && String(loadedBoard.boardId) === String(boardId) ? loadedBoard : null
  const whiteboard = useWhiteboard(boardId)
  const refreshWhiteboard = whiteboard.refresh
  const refreshForCard = whiteboard.refreshForCard
  // A live message: a card move carries the card, anything else does not.
  const onBoardMessage = useCallback(
    (_, move) => (move ? refreshForCard(move.cardId) : refreshWhiteboard()),
    [refreshForCard, refreshWhiteboard]
  )

  // The board only carries its team's id; the team itself comes from the
  // workspace the board was opened in.
  const { team, canManage, addMembers: addTeamMembers, removeMember: removeTeamMember } = useBoardTeam(workspace, board?.teamId)
  const [addingPeople, setAddingPeople] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [notice, setNotice] = useState(null)
  const [canvasOpen, setCanvasOpen] = useState(false)

  const [query, setQuery] = useState('')
  const [createColumnOpen, setCreateColumnOpen] = useState(false)
  const [view, setView] = useState('all')
  const [hiddenIds, setHiddenIds] = useState(() => getHidden(boardId))
  const [display, setDisplayState] = useState(getDisplay)

  useEffect(() => {
    if (!boardId) return undefined
    loadBoard(boardId)
    connectBoardSocket(boardId, onBoardMessage)
    setHiddenIds(getHidden(boardId))
    // Dialogs opened for the last board do not carry over.
    setSharing(false)
    setAddingPeople(false)
    setCreateColumnOpen(false)
    setCanvasOpen(false)
    return () => disconnectBoardSocket()
  }, [boardId, loadBoard, connectBoardSocket, disconnectBoardSocket, onBoardMessage])

  const reloadBoard = useCallback(() => loadBoard(boardId, { silent: true }), [loadBoard, boardId])
  const people = useMemo(() => assignablePeople(team, workspace), [team, workspace])

  // The Kanban limits follow the team size, which only the server counts,
  // so a change in who is on it means reloading the board for its new limits.
  const addMembers = useCallback(async (userIds, role) => {
    const result = await addTeamMembers(userIds, role)
    if (result?.added?.length > 0) loadBoard(boardId, { silent: true })
    return result
  }, [addTeamMembers, loadBoard, boardId])

  const removeMember = useCallback(async (userId) => {
    await removeTeamMember(userId)
    loadBoard(boardId, { silent: true })
  }, [removeTeamMember, loadBoard, boardId])

  // The modal collects a name and type; the hook wants the board it belongs to.
  const handleAddColumn = useCallback(
    (name, type) => addColumn(board.boardId, name, type),
    [addColumn, board]
  )

  const handleChangeColumnType = useCallback(async (columnId, type) => {
    try {
      await changeColumnType(columnId, type)
    } catch (err) {
      setNotice(err.message || 'Could not change the column type')
    }
  }, [changeColumnType])

  const handleToggleKanban = useCallback(async (enabled) => {
    try {
      await setKanbanMode(enabled)
    } catch (err) {
      setNotice(err.message || 'Could not change Kanban mode')
    }
  }, [setKanbanMode])

  // Rethrown, so the board also drops the card's landing animation.
  const handleMoveCard = useCallback(async (...args) => {
    try {
      await moveCard(...args)
    } catch (err) {
      setNotice(err.message || 'Could not move the card')
      throw err
    }
  }, [moveCard])

  const handleDeleteCard = useCallback(async (...args) => {
    try {
      await deleteCard(...args)
    } catch (err) {
      setNotice(err.message || 'Could not delete the card')
    }
  }, [deleteCard])

  const handleDeleteColumn = useCallback(async (columnId) => {
    try {
      await deleteColumn(columnId)
    } catch (err) {
      setNotice(err.message || 'Could not delete the column')
    }
  }, [deleteColumn])

  const toggleColumn = useCallback(
    (columnId) => setHiddenIds(toggleHidden(boardId, columnId)),
    [boardId]
  )

  const changeDisplay = useCallback((change) => setDisplayState(setDisplay(change)), [])

  // No sidebar entry is this page, so every routable one leaves it.
  const { navigate: leave, toast } = useRailNavigate(null, onNavigate)

  const allColumns = useMemo(() => board?.columns ?? [], [board])
  const { shown, hidden } = useMemo(() => partitionColumns(allColumns, hiddenIds), [allColumns, hiddenIds])

  const columns = useMemo(() => {
    const inView = filterColumnsByView(shown, view)
    return display.showEmptyColumns ? inView : inView.filter(c => (c.cards ?? []).length > 0)
  }, [shown, view, display.showEmptyColumns])

  const matchLabel = useMemo(() => countMatches(allColumns, query), [allColumns, query])

  useEffect(() => {
    if (!notice) return undefined
    const t = setTimeout(() => setNotice(null), 2200)
    return () => clearTimeout(t)
  }, [notice])

  const title = board?.name || boardName || (boardId ? `Board ${boardId}` : 'Board')
  // Both come from the server's flags on the board. Until the board has
  // loaded nothing is shown, so nothing is offered either.
  const canEdit = canEditBoard(board)
  const canDelete = canManageBoard(board)
  const canShare = canShareBoard(board)

  // The guide shows how to move a card, so it waits for a saved card on
  // screen with another column to move it to, and for dialogs to close.
  const isDialogOpen = sharing || addingPeople || createColumnOpen || canvasOpen
  // It also waits to know whether there is a whiteboard to show first.
  const canShowMove = canEdit && whiteboard.settled && !query && !isDialogOpen && columns.length > 1
    && columns.some(c => (c.cards ?? []).some(card => !card._isOptimistic))
  const guide = useGuide('board', user, canShowMove)
  const navigate = id => (id === 'guide' && canShowMove ? guide.open() : leave(id))

  const teamName = team?.name || board?.teamName || 'this team'

  const handleDeleteBoard = async () => {
    if (!window.confirm(`Delete "${title}" and all of its columns and cards?`)) return
    setDeleting(true)
    try {
      await deleteBoard(boardId)
      forgetBoard(boardId)
      forgetVisit(boardId)
      onBack?.()
    } catch (err) {
      setNotice(err.message || 'Could not delete the board')
      setDeleting(false)
    }
  }

  const crumbs = [
    { label: workspace?.name || 'Boards', onClick: onBack },
    title,
  ]

  const body = (() => {
    if (loading && !board) {
      return <div className="ui-state"><div className="ui-spinner" /><span>Loading board…</span></div>
    }
    if (error) {
      return (
        <div className="ui-state">
          <span className="ui-state-icon is-warn"><WarnIcon size={18} /></span>
          <span className="ui-state-title">Couldn't load this board</span>
          <span className="ui-state-desc">{error}</span>
          <button className="ui-btn" onClick={() => loadBoard(boardId)}>Try again</button>
        </div>
      )
    }
    if (!board) return null
    return (
      <KanbanBoard
        key={`stage-${boardId}`}
        board={board}
        columns={columns}
        hiddenColumns={hidden}
        query={query}
        showDescriptions={display.showDescriptions}
        createColumnOpen={createColumnOpen}
        onCreateColumnOpen={setCreateColumnOpen}
        onAddColumn={handleAddColumn}
        onAddCard={addCard}
        onDeleteCard={handleDeleteCard}
        onDeleteColumn={handleDeleteColumn}
        onHideColumn={toggleColumn}
        onChangeColumnType={handleChangeColumnType}
        onShowColumn={toggleColumn}
        onMoveCard={handleMoveCard}
        onEditCard={whiteboard.supported ? editCard : undefined}
        onReloadBoard={reloadBoard}
        people={people}
        readOnly={!canEdit}
      />
    )
  })()

  return (
    <AppShell
      active="boards"
      workspaces={getCachedWorkspaces()}
      activeBoardId={boardId}
      onNavigate={navigate}
      onOpenBoard={onOpenBoard}
    >
      <PageHeader crumbs={crumbs}>
        {/* Only shown when live updates are off. A board that has quietly
            stopped updating looks identical to a quiet board. */}
        {!isLive && (
          <span
            className="brd-live-off"
            role="status"
            title="Reconnecting — other people's changes may not appear yet"
          >
            <span className="brd-live-dot" aria-hidden="true" />
            Offline
          </span>
        )}
        {board && !canEdit && (
          <span className="brd-view-only" role="status" title={REASONS.viewOnly}>
            View only
          </span>
        )}
        {canShare && (
          <button
            type="button"
            className="ui-iconbtn"
            aria-label={`Invite to team ${teamName}`}
            title={`Invite to team ${teamName}`}
            onClick={() => setSharing(true)}
          >
            <InviteIcon size={15} />
          </button>
        )}
        {team && (
          <BoardMembers
            teamName={team.name}
            members={team.members}
            me={team.me}
            selfEmail={user?.email}
            onRemove={canManage ? removeMember : undefined}
            onAddPeople={canManage ? () => setAddingPeople(true) : undefined}
            addPeopleDisabledReason={canManage ? undefined : REASONS.addPeople}
          />
        )}
      </PageHeader>

      <div className="app-tabs" role="tablist" aria-label="Board views">
        <span className="app-tab is-static" title={backLabel}>
          <BoardIcon size={14} />
          {title}
        </span>
        {BOARD_VIEWS.map(v => (
          <button
            key={v.id}
            role="tab"
            aria-selected={view === v.id}
            className={`app-tab${view === v.id ? ' is-on' : ''}`}
            onClick={() => setView(v.id)}
          >
            {v.label}
          </button>
        ))}
      </div>

      <div className="app-toolbar">
        <GooeyInput
          value={query}
          onChange={setQuery}
          placeholder="Filter cards…"
          label="Search cards"
          hotkey
          anchor="start"
          className="brd-filter"
        />
        {matchLabel && <span className="app-meta">{matchLabel}</span>}

        <div className="app-toolbar-right">
          {board && whiteboard.available && (
            <button type="button" className="ui-btn" data-guide="whiteboard" onClick={() => setCanvasOpen(true)}>
              <GridIcon size={12} />
              Whiteboard
            </button>
          )}
          <button className="ui-iconbtn" onClick={() => { loadBoard(boardId); refreshWhiteboard() }} aria-label="Refresh" title="Refresh">
            <RefreshIcon size={15} />
          </button>
          {board && canEdit && (
            <KanbanModeToggle board={board} columns={allColumns} onToggle={handleToggleKanban} />
          )}
          <DisplayMenu display={display} onChange={changeDisplay} />
          {canEdit && (
            <button className="ui-btn" onClick={() => setCreateColumnOpen(true)}>
              <PlusIcon size={12} />
              Column
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              className="ui-btn is-danger"
              onClick={handleDeleteBoard}
              disabled={deleting || loading}
            >
              <TrashIcon size={12} />
              Delete
            </button>
          )}
        </div>
      </div>

      {body}

      {canvasOpen && board && whiteboard.available && (
        <BoardCanvas
          key={boardId}
          whiteboard={whiteboard}
          board={board}
          canEdit={canEdit}
          people={people}
          isLive={isLive}
          onClose={() => setCanvasOpen(false)}
          onPushed={reloadBoard}
          onEditCard={editCard}
          onReloadBoard={reloadBoard}
        />
      )}

      {sharing && canShare && (
        <ShareDialog board={board} teamName={teamName} onClose={() => setSharing(false)} />
      )}

      {addingPeople && team && (
        <AddTeamMembersModal
          team={team}
          onSubmit={addMembers}
          onClose={() => setAddingPeople(false)}
        />
      )}

      {guide.isOpen && canShowMove && <GuideTour steps={boardSteps({ whiteboard: canEdit && whiteboard.available })} onClose={guide.close} />}

      {(notice || toast) && <div className="ui-toast" role="status">{notice || toast}</div>}
    </AppShell>
  )
}
