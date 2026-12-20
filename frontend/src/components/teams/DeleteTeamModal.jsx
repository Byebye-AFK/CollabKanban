import React, { useEffect, useRef, useState } from 'react'
import Modal from '../ui/Modal'

/**
 * Deleting a team removes its boards, cards and memberships, so the
 * button stays disabled until the exact team name has been typed.
 * `onConfirm()` resolves on success; a rejection is shown inline.
 */
export default function DeleteTeamModal({ team, onConfirm, onClose }) {
  const [typed, setTyped] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const inputRef = useRef(null)

  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    inputRef.current?.focus()
    return () => { aliveRef.current = false }
  }, [])

  const matches = typed === team.name

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!matches || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      await onConfirm()
      onClose()
    } catch (err) {
      if (!aliveRef.current) return
      setError(err.message || 'Could not delete the team.')
      setSubmitting(false)
    }
  }

  return (
    <Modal
      as="form"
      onSubmit={handleSubmit}
      title={`Delete ${team.name}`}
      kicker={team.workspaceName}
      onClose={onClose}
      busy={submitting}
      footer={
        <>
          <button type="button" className="ui-btn is-ghost" onClick={onClose} disabled={submitting}>Cancel</button>
          <button type="submit" className="ui-btn is-danger" disabled={!matches || submitting}>
            {submitting ? 'Deleting…' : 'Delete team'}
          </button>
        </>
      }
    >
      <p className="ui-hint">
        This deletes the team, every board that belongs to it (with its columns and
        cards) and its memberships. It cannot be undone.
      </p>
      <label className="ui-field">
        <span className="ui-label">Type {team.name} to confirm</span>
        <input
          ref={inputRef}
          className="ui-input"
          value={typed}
          autoComplete="off"
          onChange={e => setTyped(e.target.value)}
        />
      </label>
      {error && <div className="ui-error" role="alert">{error}</div>}
    </Modal>
  )
}
