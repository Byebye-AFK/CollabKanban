import React, { useEffect, useId, useRef, useState } from 'react'
import Modal from '../ui/Modal'
import Avatar from '../Avatar'
import { removeAvatar, updateName, uploadAvatar } from '../../api/profileApi'
import { prepareAvatar } from '../../api/avatarImage'
import { useProfile } from '../../context/profileContext'
import '../../styles/profile.css'

const MAX_NAME = 50
const REMOVE = 'remove'
const SIGN_IN_CHANGED = 'Your sign-in changed in another tab. Reload to continue.'

/** Why a new name cannot be saved, or null. Length is in code points. */
function nameProblem(name) {
  const length = [...name.normalize('NFC')].length
  if (length === 0) return 'Enter a name.'
  return length > MAX_NAME ? `Use ${MAX_NAME} characters or fewer.` : null
}

/**
 * Change your name and picture. Nothing is sent until Save, and only
 * what changed. The two are saved separately: if one fails, the other is
 * kept and Save retries just the failed one.
 */
export default function EditProfileModal({ onClose }) {
  const { user, startProfileSave } = useProfile()
  // null until typed in, so a name that arrives late is not mistaken for an edit.
  const [draft, setDraft] = useState(null)
  // null (unchanged), REMOVE, or a prepared {blob, dataUrl}.
  const [picture, setPicture] = useState(null)
  const [preparing, setPreparing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errors, setErrors] = useState([])
  const fileRef = useRef(null)
  const uploadRef = useRef(null)
  // The control to give focus back to once it is enabled again.
  const refocusRef = useRef(null)
  const pickRef = useRef(0)
  const aliveRef = useRef(true)
  const hintId = useId()

  useEffect(() => {
    aliveRef.current = true
    return () => { aliveRef.current = false }
  }, [])

  const name = draft ?? user.name ?? ''
  const preview = picture === REMOVE ? null : picture?.dataUrl ?? user.avatarUrl ?? null
  const busy = saving || preparing

  // A browser drops focus to <body> when the focused control is disabled.
  useEffect(() => {
    const target = refocusRef.current
    if (busy || !target) return
    refocusRef.current = null
    const focused = document.activeElement
    if (!focused || focused === document.body || focused === target) target.focus()
  })

  const pickFile = async (e) => {
    const file = e.target.files?.[0]
    // So choosing the same file again is still a change.
    e.target.value = ''
    if (!file) return
    const pick = ++pickRef.current
    refocusRef.current = uploadRef.current
    setPreparing(true)
    setErrors([])
    try {
      const prepared = await prepareAvatar(file)
      if (aliveRef.current && pick === pickRef.current) setPicture(prepared)
    } catch (err) {
      if (aliveRef.current && pick === pickRef.current) setErrors([err.message])
    }
    if (aliveRef.current && pick === pickRef.current) setPreparing(false)
  }

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    const trimmed = name.trim()
    const newName = draft !== null && trimmed !== user.name ? trimmed : null
    const problem = newName === null ? null : nameProblem(newName)
    if (problem) {
      setErrors([problem])
      return
    }
    // Removing when there is no picture is nothing to save.
    const change = picture === REMOVE && !user.avatarUrl ? null : picture

    // The control used: the one focused, or the Save button where a click
    // does not focus it.
    const focused = document.activeElement
    refocusRef.current = focused?.matches('input, button') ? focused : e.nativeEvent.submitter
    setSaving(true)
    setErrors([])
    const { canSend, apply } = startProfileSave()
    const failed = []
    /** Sends one change, unless another tab has changed who we are. */
    const send = request => {
      if (!canSend()) throw new Error(SIGN_IN_CHANGED)
      return request()
    }
    if (newName !== null) {
      try {
        apply(await send(() => updateName(newName)))
        if (aliveRef.current) setDraft(null)
      } catch (err) {
        failed.push(`Name not saved: ${err.message || 'try again.'}`)
      }
    }
    if (change) {
      try {
        apply(await send(() => (change === REMOVE ? removeAvatar() : uploadAvatar(change.blob))))
        if (aliveRef.current) setPicture(null)
      } catch (err) {
        failed.push(`Picture not saved: ${err.message || 'try again.'}`)
      }
    }
    if (!aliveRef.current) return
    if (failed.length === 0) {
      onClose()
      return
    }
    setErrors(failed)
    setSaving(false)
  }

  return (
    <Modal
      as="form"
      onSubmit={submit}
      title="Edit profile"
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <button type="button" className="ui-btn is-ghost" onClick={() => { if (!saving) onClose() }}>Cancel</button>
          <button type="submit" className="ui-btn is-primary" disabled={busy}>
            {saving ? 'Saving…' : 'Save'}
          </button>
        </>
      }
    >
      <div className="profile-picture">
        <span className="profile-preview">
          <Avatar name={name.trim() || user.name} src={preview} size={96} />
        </span>
        <div className="profile-picture-actions">
          <button type="button" ref={uploadRef} className="ui-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
            Upload picture
          </button>
          {preview && (
            <button
              type="button"
              className="ui-btn is-ghost"
              disabled={busy}
              onClick={() => {
                // This button goes away with the picture.
                uploadRef.current?.focus()
                setPicture(user.avatarUrl ? REMOVE : null)
              }}
            >
              Remove picture
            </button>
          )}
          {preparing && <span className="ui-hint" role="status">Reading picture…</span>}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png"
            onChange={pickFile}
            aria-label="Picture file"
            hidden
          />
        </div>
      </div>

      <label className="ui-field">
        <span className="ui-label">Name</span>
        <input
          className="ui-input"
          value={name}
          onChange={e => setDraft(e.target.value)}
          autoComplete="name"
        />
      </label>

      <label className="ui-field">
        <span className="ui-label">Email</span>
        <input className="ui-input profile-readonly" value={user.email ?? ''} readOnly aria-describedby={hintId} />
      </label>
      <span className="ui-hint" id={hintId}>You sign in with this email, so it can't be changed.</span>

      {errors.length > 0 && (
        <div className="ui-error" role="alert">
          {errors.map(message => <div key={message}>{message}</div>)}
        </div>
      )}
    </Modal>
  )
}
