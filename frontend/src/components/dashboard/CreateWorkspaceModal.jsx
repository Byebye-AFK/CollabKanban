import React, { useEffect, useRef, useState } from 'react'
import Modal from '../ui/Modal'

/**
 * Name a new workspace. You become its owner, so you can then add teams
 * and boards to it.
 *
 * `onSubmit(name)` resolves on success and rejects with a user-facing
 * message, which keeps the dialog open.
 */
export default function CreateWorkspaceModal({ onSubmit, onClose }) {
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const nameRef = useRef(null)

  const canSubmit = name.trim().length > 0 && !submitting

  useEffect(() => { nameRef.current?.focus() }, [])

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (!canSubmit) return
    setSubmitting(true)
    setError(null)
    try {
      await onSubmit(name.trim())
      onClose()
    } catch (err) {
      setError(err.message || 'Could not create the workspace.')
      setSubmitting(false)
    }
  }

  return (
    <Modal
      as="form"
      onSubmit={handleSubmit}
      title="Create a workspace"
      kicker="Workspaces"
      onClose={onClose}
      footer={
        <>
          <span className="ui-hint">You'll be its owner.</span>
          <button type="button" className="ui-btn is-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="ui-btn is-primary" disabled={!canSubmit}>
            {submitting ? 'Creating…' : 'Create workspace'}
          </button>
        </>
      }
    >
      <label className="ui-field">
        <span className="ui-label">Workspace name</span>
        <input
          ref={nameRef}
          className="ui-input"
          placeholder="e.g. Product"
          value={name}
          onChange={e => setName(e.target.value)}
          maxLength={80}
        />
      </label>

      {error && <div className="ui-error" role="alert">{error}</div>}
    </Modal>
  )
}
