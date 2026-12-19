import React, { useEffect, useRef, useState } from 'react'
import Modal from './ui/Modal'
import { StatusIcon } from './shell/icons'
import { COLUMN_TYPES, guessColumnType, statusOf } from '../api/boardStatus'

/**
 * Suggested names. Picking one also picks the type it most likely
 * means; the type can still be changed before creating.
 */
const SUGGESTIONS = ['Backlog', 'Todo', 'In Progress', 'In Review', 'Done', 'Canceled']

/**
 * New column: a free-text name plus a required type. The type, not the
 * name, decides whether the column is To do, In progress or Done, so
 * the board's Kanban limits know which cards to count.
 */
export default function CreateColumnModal({ onSubmit, onClose }) {
  const [name, setName] = useState('')
  const [type, setType] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const inputRef = useRef(null)

  useEffect(() => { inputRef.current?.focus() }, [])

  const disabled = !name.trim() || !type || submitting

  const handleSubmit = async () => {
    if (disabled) return
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(name.trim(), type)
      onClose()
    } catch (err) {
      setError(err.message || 'Failed to create column.')
      setSubmitting(false)
    }
  }

  const pickSuggestion = (s) => {
    setName(s)
    setType(guessColumnType(s))
  }

  return (
    <Modal
      title="New column"
      onClose={onClose}
      footer={
        <>
          <span className="ui-hint">{type ? '↵ to create' : 'Pick a column type'}</span>
          <button className="ui-btn is-ghost" onClick={onClose}>Cancel</button>
          <button className="ui-btn is-primary" onClick={handleSubmit} disabled={disabled}>
            {submitting ? 'Creating…' : 'Create column'}
          </button>
        </>
      }
    >
      <div className="ui-field">
        <label className="ui-label" htmlFor="column-name">Column name</label>
        <input
          id="column-name"
          ref={inputRef}
          className="ui-input"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleSubmit() }}
          placeholder="e.g. In Review"
          maxLength={80}
        />
      </div>

      <div className="brd-suggest">
        {SUGGESTIONS.map(s => (
          <button
            key={s}
            type="button"
            className={`ui-chip${name === s ? ' is-on' : ''}`}
            onClick={() => pickSuggestion(s)}
          >
            <StatusIcon status={statusOf({ type: guessColumnType(s) })} size={12} />
            {s}
          </button>
        ))}
      </div>

      <div className="ui-field">
        <span className="ui-label" id="column-type-label">Column type</span>
        <div className="brd-type-picker" role="radiogroup" aria-labelledby="column-type-label">
          {COLUMN_TYPES.map(t => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={type === t.id}
              className={`ui-chip${type === t.id ? ' is-on' : ''}`}
              onClick={() => setType(t.id)}
            >
              <StatusIcon status={t.status} size={12} />
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="ui-error" role="alert">{error}</div>}
    </Modal>
  )
}
