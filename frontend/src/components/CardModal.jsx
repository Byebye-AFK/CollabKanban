import React, { useEffect, useRef, useState } from 'react'
import Modal from './ui/Modal'
import { StatusIcon } from './shell/icons'
import { cleanLine } from '../api/whiteboardApi'
import { useLivePerson } from '../context/profileContext'

const MAX_TITLE = 255
const MAX_DESCRIPTION = 2000

const fieldsOf = card => ({
  title: card?.title ?? '',
  description: card?.description ?? '',
  assignedTo: card?.assignedTo != null ? String(card.assignedTo) : '',
})

/** The fields that differ from the card as loaded, ready to PATCH. */
function changesTo(base, fields) {
  const was = fieldsOf(base)
  return {
    ...(fields.title !== was.title && { title: cleanLine(fields.title) }),
    ...(fields.description !== was.description && { description: fields.description.trim() }),
    ...(fields.assignedTo !== was.assignedTo && {
      assignedTo: fields.assignedTo ? Number(fields.assignedTo) : null,
    }),
  }
}

/**
 * A card's form, after Linear's "New issue": the title as a heading-sized
 * field, the description as a bare text area, and its column named at the
 * top. Without `card` it creates one in `columnId`; with `card` it edits
 * that one, or only shows it when `readOnly`.
 *
 * Editing sends only what changed, with the version it started from. What
 * is typed is never replaced unless the person asks for the latest.
 *
 * @param {Function} onSubmit create: `({ title, description, columnId, assignedTo? })`;
 *   edit: `(cardId, changes)`
 * @param {Function} [onReload] edit: resolves to the card as the server has it now
 * @param {Array} [people] who can be assigned
 */
export default function CardModal({
  card,
  columnId,
  columnName,
  status,
  people = [],
  readOnly = false,
  onSubmit,
  onReload,
  onClose,
}) {
  const isEdit = Boolean(card)
  // The card as the edit started; a live refetch changes `card`, not this.
  const [base, setBase] = useState(card)
  const [fields, setFields] = useState(() => fieldsOf(card))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [conflict, setConflict] = useState(false)
  const titleRef = useRef(null)
  const live = useLivePerson()

  useEffect(() => { if (!readOnly) titleRef.current?.focus() }, [readOnly])

  // Someone only reading has nothing to lose, so theirs follows the board.
  const shown = readOnly ? fieldsOf(card) : fields
  const change = key => e => setFields(prev => ({ ...prev, [key]: e.target.value }))

  // Whoever holds the card stays listed, even if no longer on the team.
  const holder = readOnly ? card : base
  const options = people.map(live)
  if (holder?.assignedTo != null && !options.some(p => p.userId === holder.assignedTo)) {
    options.push({ userId: holder.assignedTo, name: holder.assignedToName || 'Someone else' })
  }

  const handleSubmit = async () => {
    if (readOnly || !cleanLine(fields.title) || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      if (isEdit) {
        const changes = changesTo(base, fields)
        if (Object.keys(changes).length > 0) {
          await onSubmit(card.cardId, { ...changes, version: base.version })
        }
      } else {
        await onSubmit({
          title: cleanLine(fields.title),
          description: fields.description.trim(),
          columnId,
          assignedTo: fields.assignedTo ? Number(fields.assignedTo) : undefined,
        })
      }
      onClose()
    } catch (err) {
      if (isEdit && err.status === 409) setConflict(true)
      else setError(err.message || (isEdit ? 'Failed to save the card.' : 'Failed to create card.'))
      setSubmitting(false)
    }
  }

  const loadLatest = async () => {
    const latest = await onReload?.()
    if (!latest) {
      setError('Could not load this card. It may have been deleted.')
      return
    }
    setBase(latest)
    setFields(fieldsOf(latest))
    setConflict(false)
    setError(null)
    titleRef.current?.focus()
  }

  // ⌘/Ctrl-Enter submits from anywhere in the form, including the
  // textarea where a bare Enter has to stay a newline.
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleSubmit()
  }

  const action = isEdit ? (submitting ? 'Saving…' : 'Save') : (submitting ? 'Creating…' : 'Create card')

  return (
    <Modal
      title={readOnly ? 'Card' : isEdit ? 'Edit card' : 'New card'}
      kicker={<><StatusIcon status={status} size={12} />{columnName}</>}
      onClose={onClose}
      footer={readOnly ? <button className="ui-btn" onClick={onClose}>Close</button> : (
        <>
          <span className="ui-hint">{isEdit ? '⌘↵ to save' : '⌘↵ to create'}</span>
          <button className="ui-btn is-ghost" onClick={onClose}>Cancel</button>
          <button
            className="ui-btn is-primary"
            onClick={handleSubmit}
            disabled={!cleanLine(fields.title) || submitting}
          >
            {action}
          </button>
        </>
      )}
    >
      <div onKeyDown={handleKeyDown} style={{ display: 'contents' }}>
        <input
          ref={titleRef}
          className="ui-input is-bare"
          value={shown.title}
          onChange={change('title')}
          placeholder="Card title"
          aria-label="Title"
          maxLength={MAX_TITLE}
          readOnly={readOnly}
        />

        <textarea
          className="ui-textarea is-bare"
          value={shown.description}
          onChange={change('description')}
          placeholder={readOnly ? 'No description' : 'Add description…'}
          aria-label="Description"
          maxLength={MAX_DESCRIPTION}
          readOnly={readOnly}
        />

        <div className="ui-field">
          <label className="ui-label" htmlFor="card-assignee">Assignee</label>
          <select
            id="card-assignee"
            className="ui-select"
            value={shown.assignedTo}
            onChange={change('assignedTo')}
            disabled={readOnly}
          >
            <option value="">Unassigned</option>
            {options.map(p => <option key={p.userId} value={p.userId}>{p.name}</option>)}
          </select>
        </div>
      </div>

      {conflict && (
        <div className="ui-error brd-conflict" role="alert">
          <span>Someone else changed this card. What you typed is still here.</span>
          <button type="button" className="ui-btn" onClick={loadLatest}>Load the latest</button>
        </div>
      )}
      {error && <div className="ui-error" role="alert">{error}</div>}
    </Modal>
  )
}
