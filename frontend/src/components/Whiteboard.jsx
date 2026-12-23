import React, { useEffect, useId, useRef, useState } from 'react'
import Avatar from './Avatar'
import { CloseIcon, PlusIcon, TrashIcon } from './shell/icons'
import { avatarUrl } from '../api/profileApi'
import { getWhiteboardFolded, setWhiteboardFolded } from '../api/boardPrefsApi'
import { columnTypeLabel } from '../api/boardStatus'
import { MAX_DESCRIPTION, MAX_NAME, cleanLine, parseTasks, tasksProblem } from '../api/whiteboardApi'
import { useLivePerson } from '../context/profileContext'

/** How long the delete button waits for its confirming second click. */
const CONFIRM_MS = 2400

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** What a message about a task was raised against; it goes once this differs. */
const stateOf = (items, id) => JSON.stringify(items.find(i => i.id === id) ?? null)

const hasChanges = draft => draft !== null
  && (draft.name !== draft.base.name || draft.description !== (draft.base.description ?? ''))

/**
 * The box tasks are typed or pasted into. Enter adds; several pasted lines
 * are added at once. Text leaves the box when sent and comes back if the
 * server refuses it, so nothing typed is lost.
 */
function AddBox({ inputRef, onAdd }) {
  const [text, setText] = useState('')
  const [error, setError] = useState(null)
  const errorId = useId()

  const submit = async (value) => {
    const names = parseTasks(value)
    const problem = tasksProblem(names)
    if (problem) {
      setText(value)
      setError(problem)
      return
    }
    setError(null)
    if (names.length === 0) return
    setText('')
    try {
      await onAdd(names)
    } catch (err) {
      setText(typed => (typed ? `${value}\n${typed}` : value))
      setError(err.message || 'Could not add to the whiteboard.')
    }
  }

  const handlePaste = (e) => {
    const pasted = e.clipboardData.getData('text')
    if (parseTasks(pasted).length < 2) return
    e.preventDefault()
    const { selectionStart, selectionEnd } = e.target
    const before = text.slice(0, selectionStart)
    // The paste starts its own line, so it does not glue onto a half-typed task.
    const gap = before && !before.endsWith('\n') ? '\n' : ''
    submit(before + gap + pasted + text.slice(selectionEnd))
  }

  const handleKeyDown = (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    submit(text)
  }

  return (
    <div className="wb-add">
      <div className="wb-add-row">
        <textarea
          ref={inputRef}
          className="ui-textarea wb-add-input"
          rows={Math.min(text.split('\n').length, 4)}
          value={text}
          onChange={e => { setText(e.target.value); setError(null) }}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          placeholder="Add a task, or paste a list"
          aria-label="Add tasks, one per line"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <button
          type="button"
          className="ui-btn"
          onClick={() => { inputRef.current.focus(); submit(text) }}
          disabled={!text.trim()}
        >
          <PlusIcon size={12} />
          Add
        </button>
      </div>
      {error && <div className="ui-error" id={errorId} role="alert">{error}</div>}
    </div>
  )
}

/** The open edit form. Its values live with the panel, so refetches leave it alone. */
function EditForm({ draft, isGone, onChange, onSave, onCancel, onLoadLatest }) {
  const nameRef = useRef(null)
  useEffect(() => { nameRef.current?.focus() }, [])

  const handleSubmit = (e) => {
    e.preventDefault()
    onSave()
  }

  return (
    <form
      className="wb-form"
      onSubmit={handleSubmit}
      onKeyDown={e => { if (e.key === 'Escape') onCancel() }}
    >
      <input
        ref={nameRef}
        className="ui-input"
        value={draft.name}
        onChange={e => onChange({ name: e.target.value })}
        aria-label="Task name"
        maxLength={MAX_NAME}
      />
      <textarea
        className="ui-textarea"
        rows={2}
        value={draft.description}
        onChange={e => onChange({ description: e.target.value })}
        aria-label="Task description"
        placeholder="Description (optional)"
        maxLength={MAX_DESCRIPTION}
      />
      {isGone && <div className="ui-error" role="alert">Someone else removed this task.</div>}
      {draft.error && <div className="ui-error" role="alert">{draft.error}</div>}
      <div className="wb-form-actions">
        {draft.conflict && !isGone && (
          <button type="button" className="ui-btn" onClick={onLoadLatest}>Load the latest</button>
        )}
        <button type="button" className="ui-btn is-ghost" onClick={onCancel}>Cancel</button>
        <button type="submit" className="ui-btn is-primary" disabled={!cleanLine(draft.name) || draft.saving || isGone}>
          {draft.saving ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  )
}

const EDIT_BLOCKED = 'Save or cancel the task you are editing first.'

/** One task, waiting or already on the board. */
function Task({ item, canEdit, isPushing, editBlockedId, onPush, onEdit, onDelete }) {
  const [confirming, setConfirming] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const timer = useRef(null)
  const live = useLivePerson()
  useEffect(() => () => clearTimeout(timer.current), [])

  const { card } = item
  const name = card ? card.title : item.name
  const by = item.createdBy && live({
    userId: item.createdBy.userId,
    name: item.createdBy.userName,
    avatarUrl: avatarUrl(item.createdBy.avatarPath),
  })
  const isDone = card?.status === 'DONE'

  const handleDelete = async () => {
    clearTimeout(timer.current)
    if (!confirming) {
      setConfirming(true)
      timer.current = setTimeout(() => setConfirming(false), CONFIRM_MS)
      return
    }
    setDeleting(true)
    await onDelete(item)
    setDeleting(false)
    setConfirming(false)
  }

  const deleteLabel = card ? `Take ${name} off the whiteboard` : `Delete ${name}`

  return (
    <div className="wb-task">
      <div className="wb-task-text">
        <span className={`wb-task-name${isDone ? ' is-done' : ''}`}>{name}</span>
        {!card && item.description && (
          <span className="wb-task-desc" title={item.description}>{item.description}</span>
        )}
      </div>
      {card && <span className="ui-chip wb-status">{columnTypeLabel(card.status) ?? card.columnName}</span>}
      {by?.name && (
        <span className="wb-by" title={`Added by ${by.name}`}>
          <span className="wb-sr">Added by </span>
          <Avatar name={by.name} src={by.avatarUrl} size={20} />
        </span>
      )}
      {canEdit && (
        <div className="wb-actions">
          {!card && (
            <>
              <button
                type="button"
                className="ui-btn"
                onClick={() => onPush(item)}
                disabled={isPushing}
                aria-label={`Push ${name} to To do`}
              >
                {isPushing ? 'Pushing…' : 'Push to To do'}
              </button>
              <button
                type="button"
                className="ui-btn is-ghost"
                data-edit={item.id}
                onClick={() => { if (!editBlockedId) onEdit(item) }}
                aria-label={`Edit ${name}`}
                aria-disabled={editBlockedId ? true : undefined}
                aria-describedby={editBlockedId}
                title={editBlockedId ? EDIT_BLOCKED : undefined}
              >
                Edit
              </button>
            </>
          )}
          <button
            type="button"
            className={`ui-iconbtn wb-del${confirming ? ' is-confirming' : ''}`}
            onClick={handleDelete}
            onBlur={() => setConfirming(false)}
            disabled={deleting}
            aria-label={confirming ? `Confirm: ${deleteLabel}` : deleteLabel}
            title={confirming ? 'Click again to confirm' : card ? 'Take off the whiteboard' : 'Delete task'}
          >
            <TrashIcon size={13} />
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * Whiteboard — where everything that needs doing is dumped, above the
 * columns, and pushed into To do when it is ready.
 *
 * @param {object} whiteboard what useWhiteboard returns
 * @param {boolean} canEdit viewers only read
 * @param {Function} onPushed called after a push, or a refused one, so the board refetches
 */
export default function Whiteboard({ boardId, whiteboard, canEdit, onPushed }) {
  const { items, pushing } = whiteboard
  const [folded, setFolded] = useState(() => getWhiteboardFolded(boardId))
  const [draft, setDraft] = useState(null)
  const [error, setError] = useState(null)
  const [announcement, setAnnouncement] = useState('')
  const panelRef = useRef(null)
  const inputRef = useRef(null)
  const refocusRef = useRef(null)
  const bodyId = useId()
  const titleId = useId()
  const blockedId = useId()

  const pushed = items.filter(i => i.card).length
  const hasFinished = items.some(i => i.card?.status === 'DONE')

  // After the person's own action removed what they were on; never on a refetch.
  useEffect(() => {
    if (refocusRef.current === null) return
    const target = panelRef.current?.querySelector(refocusRef.current)
    refocusRef.current = null
    target?.focus()
  })

  const toggle = () => {
    setFolded(!folded)
    setWhiteboardFolded(boardId, !folded)
  }

  /** Whether focus is still where the action left it, so it may be moved on. */
  const focusIsIn = id => document.activeElement === document.body
    || Boolean(panelRef.current?.querySelector(`[data-item="${id}"]`)?.contains(document.activeElement))

  // A message about a task goes when that task changes or leaves the list.
  useEffect(() => {
    if (error?.itemId === undefined) return
    const now = stateOf(items, error.itemId)
    if (error.seen === undefined) setError({ ...error, seen: now })
    else if (error.seen !== now) setError(null)
  }, [items, error])

  const fail = (err, fallback, itemId) => setError({ message: err.message || fallback, itemId })

  const dismiss = () => {
    setError(null)
    const next = panelRef.current?.querySelector(folded ? '.wb-fold' : '.wb-add-input, .wb-fold')
    next?.focus()
  }

  const add = async (names) => {
    await whiteboard.add(names.map(name => ({ name })))
    setError(null)
    setAnnouncement(`${plural(names.length, 'task')} added to the whiteboard.`)
  }

  const push = async (item) => {
    try {
      const result = await whiteboard.push(item.id)
      if (!result) return
      setError(null)
      setAnnouncement(`${item.name} added to To do.`)
      if (focusIsIn(item.id)) refocusRef.current = `[data-item="${item.id}"]`
      onPushed?.()
    } catch (err) {
      fail(err, 'Could not push that task.', item.id)
      if (err.status === 409) onPushed?.()
    }
  }

  const remove = async (item) => {
    const index = items.findIndex(i => i.id === item.id)
    const neighbour = items[index + 1] ?? items[index - 1]
    try {
      await whiteboard.remove(item.id)
      setError(null)
      setAnnouncement(`${item.card?.title ?? item.name} removed from the whiteboard.`)
      if (focusIsIn(item.id)) {
        refocusRef.current = neighbour ? `[data-item="${neighbour.id}"]` : '.wb-add-input'
      }
    } catch (err) {
      fail(err, 'Could not delete that task.', item.id)
    }
  }

  const clearFinished = async (e) => {
    const button = e.currentTarget
    try {
      await whiteboard.clearFinished()
      setError(null)
      setAnnouncement('Finished tasks cleared.')
      // The button goes with the finished tasks, taking focus with it.
      if (document.activeElement === button || document.activeElement === document.body) {
        inputRef.current?.focus()
      }
    } catch (err) {
      fail(err, 'Could not clear finished tasks.')
    }
  }

  const startEdit = (item) => setDraft({
    id: item.id,
    index: items.findIndex(i => i.id === item.id),
    base: item,
    name: item.name,
    description: item.description ?? '',
  })

  const changeDraft = change => setDraft(prev => prev && { ...prev, ...change })

  const closeEdit = () => {
    refocusRef.current = `[data-edit="${draft.id}"]`
    setDraft(null)
  }

  const save = async () => {
    const { id, base, name, description } = draft
    if (!cleanLine(name) || draft.saving) return
    const changes = {
      ...(name !== base.name && { name: cleanLine(name) }),
      ...(description !== (base.description ?? '') && { description: description.trim() }),
    }
    if (Object.keys(changes).length === 0) return closeEdit()
    changeDraft({ saving: true, error: null })
    try {
      await whiteboard.update(id, { ...changes, version: base.version })
      setError(null)
      if (focusIsIn(id)) refocusRef.current = `[data-edit="${id}"]`
      setDraft(prev => (prev?.id === id ? null : prev))
    } catch (err) {
      setDraft(prev => (prev?.id === id
        ? { ...prev, saving: false, conflict: err.status === 409, error: err.message || 'Could not save.' }
        : prev))
    }
  }

  const loadLatest = () => {
    const latest = items.find(i => i.id === draft.id)
    if (!latest) return
    changeDraft({
      base: latest,
      name: latest.name,
      description: latest.description ?? '',
      conflict: false,
      error: null,
    })
  }

  // A task removed while being edited keeps its place until the form closes.
  const isGone = draft !== null && !items.some(i => i.id === draft.id)
  const rows = isGone
    ? [...items.slice(0, draft.index), draft.base, ...items.slice(draft.index)]
    : items

  return (
    <section className="wb" ref={panelRef} aria-labelledby={titleId} data-guide="whiteboard">
      <header className="wb-head">
        <button
          type="button"
          className="wb-fold"
          onClick={toggle}
          aria-expanded={!folded}
          aria-controls={bodyId}
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 3.5 5 6.5 8 3.5" /></svg>
          <span id={titleId}>Whiteboard</span>
        </button>
        {items.length > 0 && <span className="wb-count">{pushed} of {items.length} on the board</span>}
        {canEdit && hasFinished && (
          <button type="button" className="ui-btn is-ghost wb-clear" onClick={clearFinished}>
            Clear finished
          </button>
        )}
      </header>

      {/* Outside the folded body, so a failure is seen either way. */}
      {error && (
        <div className="ui-error wb-error" role="alert">
          <span>{error.message}</span>
          <button type="button" className="ui-iconbtn is-sm" onClick={dismiss} aria-label="Dismiss message">
            <CloseIcon size={12} />
          </button>
        </div>
      )}

      {/* Hidden rather than removed, so folding keeps what was typed. */}
      <div className="wb-body" id={bodyId} hidden={folded}>
        {canEdit && <AddBox inputRef={inputRef} onAdd={add} />}
        {rows.length === 0 ? (
          <p className="wb-empty">
            {canEdit
              ? 'Nothing here yet. Write down everything that needs doing, then push tasks to To do when you are ready.'
              : 'Nothing on the whiteboard yet.'}
          </p>
        ) : (
          <ul className="wb-list">
            {rows.map(item => (
              <li key={item.id} data-item={item.id} tabIndex={-1}>
                {draft?.id === item.id ? (
                  <EditForm
                    draft={draft}
                    isGone={isGone}
                    onChange={changeDraft}
                    onSave={save}
                    onCancel={closeEdit}
                    onLoadLatest={loadLatest}
                  />
                ) : (
                  <Task
                    item={item}
                    canEdit={canEdit}
                    isPushing={pushing.has(item.id)}
                    editBlockedId={hasChanges(draft) ? blockedId : undefined}
                    onPush={push}
                    onEdit={startEdit}
                    onDelete={remove}
                  />
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
      <span className="wb-sr" id={blockedId} aria-hidden="true">{EDIT_BLOCKED}</span>
      <div className="wb-sr" role="status">{announcement}</div>
    </section>
  )
}
