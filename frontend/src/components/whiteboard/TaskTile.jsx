import React, { memo, useEffect, useRef, useState } from 'react'
import Avatar from '../Avatar'
import { TrashIcon } from '../shell/icons'
import { avatarUrl } from '../../api/profileApi'
import { columnTypeLabel } from '../../api/boardStatus'
import { useLivePerson } from '../../context/profileContext'
import { placeStyle, titleOf } from './objects'

/** How long a delete button waits for its confirming second click. */
const CONFIRM_MS = 2400

const STATUS_CLASS = { TODO: 'is-todo', IN_PROGRESS: 'is-progress', DONE: 'is-done-status' }

export const EDIT_BLOCKED = 'Save or cancel the task you are editing first.'

/** A button that acts on its second click. */
function ConfirmButton({ label, title, className, onConfirm, children }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  const click = async () => {
    clearTimeout(timer.current)
    if (!confirming) {
      setConfirming(true)
      timer.current = setTimeout(() => setConfirming(false), CONFIRM_MS)
      return
    }
    setBusy(true)
    await onConfirm()
    setBusy(false)
    setConfirming(false)
  }

  return (
    <button
      type="button"
      className={`${className}${confirming ? ' is-confirming' : ''}`}
      onClick={click}
      onBlur={() => setConfirming(false)}
      disabled={busy}
      aria-label={confirming ? `Confirm: ${label}` : label}
      title={confirming ? 'Click again to confirm' : title}
    >
      {typeof children === 'function' ? children(confirming) : children}
    </button>
  )
}

/**
 * One task on the canvas, waiting or already a card. The tile has a fixed
 * size, so long text is cut with an ellipsis and kept whole in its title.
 */
function TaskTile({
  object, description, canEdit, selected, selectedId, isPushing, editBlockedId,
  onPush, onEdit, onDelete, onOpen,
}) {
  const live = useLivePerson()
  const item = object.data
  const { card } = item
  const title = titleOf(item)
  const by = item.createdBy && live({
    userId: item.createdBy.userId,
    name: item.createdBy.userName,
    avatarUrl: avatarUrl(item.createdBy.avatarPath),
  })
  const status = card ? columnTypeLabel(card.status) ?? card.columnName : 'Waiting'

  return (
    <div
      role="group"
      className={`wb-obj wb-task ${card ? 'is-card' : 'is-waiting'}${selected ? ' is-selected' : ''}`}
      style={placeStyle(object)}
      data-key={object.key}
      tabIndex={0}
      aria-label={object.name}
      aria-describedby={selected ? selectedId : undefined}
    >
      <div className="wb-task-row">
        <span className={`wb-task-name${card?.status === 'DONE' ? ' is-done' : ''}`} title={title}>{title}</span>
        <span className={`ui-chip wb-status ${card ? STATUS_CLASS[card.status] ?? '' : 'is-none'}`}>{status}</span>
      </div>
      <div className="wb-task-desc" title={description || undefined}>{description}</div>
      <div className="wb-task-row wb-actions">
        {by?.name && (
          <span className="wb-by" title={`Added by ${by.name}`}>
            <span className="wb-sr">Added by </span>
            <Avatar name={by.name} src={by.avatarUrl} size={18} />
          </span>
        )}
        {card && (
          <button type="button" className="ui-btn" onClick={() => onOpen(object.key)} aria-label={`Open card ${title}`}>
            Open
          </button>
        )}
        {canEdit && !card && (
          <>
            <button
              type="button"
              className="ui-btn"
              onClick={() => onPush(item)}
              disabled={isPushing}
              aria-label={`Push ${title} to To do`}
            >
              {isPushing ? 'Pushing…' : 'Push to To do'}
            </button>
            <button
              type="button"
              className="ui-btn is-ghost"
              data-edit={item.id}
              onClick={() => { if (!editBlockedId) onEdit(object.key) }}
              aria-label={`Edit ${title}`}
              aria-disabled={editBlockedId ? true : undefined}
              aria-describedby={editBlockedId}
              title={editBlockedId ? EDIT_BLOCKED : undefined}
            >
              Edit
            </button>
            <ConfirmButton label={`Delete ${title}`} title="Delete task" className="ui-iconbtn wb-del" onConfirm={() => onDelete(object.key)}>
              <TrashIcon size={13} />
            </ConfirmButton>
          </>
        )}
        {canEdit && card && (
          <ConfirmButton
            label={`Take ${title} off the whiteboard`}
            title="The card stays on the board"
            className="ui-btn is-ghost wb-del"
            onConfirm={() => onDelete(object.key)}
          >
            {confirming => (confirming ? 'Click to confirm' : 'Take off')}
          </ConfirmButton>
        )}
      </div>
    </div>
  )
}

export default memo(TaskTile)
