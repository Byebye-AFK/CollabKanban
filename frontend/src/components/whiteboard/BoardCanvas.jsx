import React, { useId, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import AddBox from './AddBox'
import CanvasHeader from './CanvasHeader'
import CardDialog from './CardDialog'
import CardPicker from './CardPicker'
import DetailsDialog from './DetailsDialog'
import Notices from './Notices'
import Stage from './Stage'
import TaskForm from './TaskForm'
import { EDIT_BLOCKED } from './TaskTile'
import Toolbar from './Toolbar'
import ZoomControls from './ZoomControls'
import { boardCards } from './cards'
import { toScreen } from './geometry'
import { useCanvasControls } from '../../hooks/useCanvasControls'
import { useCanvasModel } from '../../hooks/useCanvasModel'
import { useDialogFocus } from '../../hooks/useDialogFocus'
import { useStable } from '../../hooks/useStable'
import '../../styles/whiteboard.css'

/** Room the task form needs, to keep it on screen. */
const FORM = { width: 280, height: 260 }

/**
 * BoardCanvas — the board's whiteboard, full screen: tasks and cards, notes,
 * text, boxes and arrows.
 *
 * @param {object} whiteboard what useWhiteboard returns
 * @param {object} board the loaded board, for its cards
 * @param {boolean} canEdit viewers pan, zoom and open cards only
 * @param {Function} onPushed called after a push, or a refused one, so the board refetches
 */
export default function BoardCanvas({
  whiteboard, board, canEdit, people, isLive = true, onClose, onPushed, onEditCard, onReloadBoard,
}) {
  const rootRef = useRef(null)
  const stageRef = useRef(null)
  const addRef = useRef(null)
  const selectedId = useId()
  const blockedId = useId()
  const model = useCanvasModel({ rootRef, stageRef, whiteboard, board, canEdit, onPushed, onReloadBoard, onClose })
  const handlers = useCanvasControls({ rootRef, stageRef, model, canEdit })
  const onTab = useDialogFocus(rootRef, stageRef)
  const { objects, editor, viewport, actions, arrowFrom, arrowTo } = model

  /** Keyboard focus may land on something out of view. */
  const revealFocused = (e) => {
    const object = objects.get(e.target.getAttribute('data-key'))
    if (object && e.target.matches(':focus-visible')) viewport.reveal(object)
  }

  // The same functions for every render, so a tile is only drawn when it changes.
  const tileActions = useStable({
    onPush: item => model.push(item),
    onEdit: key => editor.open(objects.get(key).data),
    onDelete: key => model.remove([key]),
    onOpen: key => model.openCard(key),
  })
  const descriptions = useMemo(
    () => new Map(boardCards(board).map(c => [c.card.cardId, c.card.description])),
    [board],
  )
  const editBlockedId = editor.isDirty ? blockedId : undefined
  const tiles = useMemo(
    () => ({ ...tileActions, descriptions, pushing: whiteboard.pushing, editBlockedId }),
    [tileActions, descriptions, whiteboard.pushing, editBlockedId],
  )
  const arrowDraft = useMemo(
    () => (arrowTo && objects.has(arrowFrom) ? { from: objects.get(arrowFrom), to: arrowTo } : null),
    [arrowFrom, arrowTo, objects],
  )
  const reading = model.details && objects.get(model.details)

  const formStyle = () => {
    const at = toScreen(viewport.view, objects.get(editor.key) ?? editor.held)
    const width = stageRef.current?.clientWidth || window.innerWidth
    const height = stageRef.current?.clientHeight || window.innerHeight
    return {
      left: Math.max(8, Math.min(at.x, width - FORM.width - 8)),
      top: Math.max(8, Math.min(at.y, height - FORM.height)),
    }
  }

  const placedCards = new Set(whiteboard.items.map(i => i.card?.cardId))

  return createPortal(
    // The dialogs are beside the canvas, not in it, so their keys stay theirs.
    <>
      <div ref={rootRef} className="wb-screen" role="dialog" aria-modal="true" aria-label="Whiteboard" onKeyDown={onTab}>
        <CanvasHeader
          items={whiteboard.items}
          canEdit={canEdit}
          isLive={isLive}
          onClearFinished={model.clearFinished}
          onClose={model.requestClose}
        />

        {canEdit && (
          <Toolbar
            tool={model.tool}
            onTool={model.pickTool}
            several={model.several}
            onSeveral={model.toggleSeveral}
            onAddCards={() => model.setPicking(true)}
            onUndo={model.undo}
            onRedo={model.redo}
            canUndo={model.canUndo}
            canRedo={model.canRedo}
          />
        )}

        <div className="wb-area">
          <Stage
            stageRef={stageRef}
            view={viewport.view}
            handlers={handlers}
            tool={model.tool}
            several={model.several}
            objects={objects}
            arrows={model.arrows}
            arrowDraft={arrowDraft}
            marquee={model.marquee}
            selection={model.selection}
            selectedId={selectedId}
            canEdit={canEdit}
            editor={model.shapeEditor.draft ? model.shapeEditor : null}
            tiles={tiles}
            onFocus={revealFocused}
          />

          {objects.size === 0 && (
            <p className="wb-empty">
              {canEdit
                ? 'Nothing here yet. Write down everything that needs doing, then push tasks to To do when you are ready.'
                : 'Nothing on the whiteboard yet.'}
            </p>
          )}

          <Notices model={model} canEdit={canEdit} onDismissed={() => stageRef.current?.focus()} />

          {editor.draft && (
            <TaskForm
              key={editor.key}
              draft={editor.draft}
              isGone={editor.isGone}
              style={formStyle()}
              onChange={editor.change}
              onSave={editor.submit}
              onCancel={editor.close}
              onLoadLatest={editor.loadLatest}
            />
          )}

          <div className="wb-dock">
            {canEdit && <AddBox inputRef={addRef} onAdd={actions.addTasks} />}
            <ZoomControls viewport={viewport} />
          </div>
        </div>

        <span className="wb-sr" id={selectedId} aria-hidden="true">Selected</span>
        <span className="wb-sr" id={blockedId} aria-hidden="true">{EDIT_BLOCKED}</span>
        <div className="wb-sr" role="status">
          <span key={model.message.announcement.n}>{model.message.announcement.text}</span>
        </div>
      </div>

      {model.isPicking && (
        <CardPicker
          cards={boardCards(board).filter(c => !placedCards.has(c.card.cardId))}
          onAdd={actions.addCards}
          onClose={() => model.setPicking(false)}
        />
      )}

      {reading && <DetailsDialog object={reading} onClose={() => model.setDetails(null)} />}

      {model.card && (
        <CardDialog
          opened={model.card}
          board={board}
          people={people}
          canEdit={canEdit}
          onSubmit={async (cardId, changes) => {
            await onEditCard(cardId, changes)
            whiteboard.refresh()
          }}
          onReload={onReloadBoard}
          onClose={() => model.setCard(null)}
        />
      )}
    </>,
    document.body,
  )
}
