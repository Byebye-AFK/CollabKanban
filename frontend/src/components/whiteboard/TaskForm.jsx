import React, { useEffect, useRef } from 'react'
import { MAX_DESCRIPTION, MAX_NAME, cleanLine } from '../../api/whiteboardApi'

/**
 * The open edit form of a waiting task. Its values live with the canvas, so
 * refetches leave it alone. It is drawn at screen size beside its tile.
 */
export default function TaskForm({ draft, isGone, style, onChange, onSave, onCancel, onLoadLatest }) {
  const nameRef = useRef(null)
  useEffect(() => { nameRef.current?.focus({ preventScroll: true }) }, [])

  const handleSubmit = (e) => {
    e.preventDefault()
    onSave()
  }

  return (
    <form
      className="wb-form"
      style={style}
      aria-label="Edit task"
      onSubmit={handleSubmit}
      onKeyDown={e => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        onCancel()
      }}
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
        rows={3}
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
