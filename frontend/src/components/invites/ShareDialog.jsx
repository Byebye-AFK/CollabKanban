import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import Modal from '../ui/Modal'
import { createInvite, listTeamInvites, revokeInvite, inviteUrl } from '../../api/invitesApi'
import { roleLabel } from '../../api/roleLabels'
import './invites.css'

const EXPIRY_DAYS = [1, 7, 30]
const DEFAULT_EXPIRY = 7
const DEFAULT_MAX_USES = 10
const MAX_USES_ERROR = 'Enter a number from 1 to 100.'
const COPY_FALLBACK = 'Copying is not available here. Press Ctrl+C to copy the selected link.'

const formatDate = iso => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The share-link dialog on a board: make a link, copy it once, manage the team's links. */
export default function ShareDialog({ board, teamName, onClose }) {
  const ids = { role: useId(), expiry: useId(), max: useId(), link: useId() }
  const roles = board?.grantableRoles ?? []
  const teamId = board?.teamId

  const [pickedRole, setRole] = useState(roles[0] ?? 'VIEWER')
  // Follows grantableRoles: a pick that is no longer offered falls back to the first one.
  const role = roles.includes(pickedRole) ? pickedRole : roles[0]
  const [expiry, setExpiry] = useState(String(DEFAULT_EXPIRY))
  const [maxUses, setMaxUses] = useState(String(DEFAULT_MAX_USES))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [created, setCreated] = useState(null)
  const [copyNote, setCopyNote] = useState(null)
  const [links, setLinks] = useState(null)
  const [linksError, setLinksError] = useState(false)
  const [revokeError, setRevokeError] = useState(null)
  const linkRef = useRef(null)
  const alive = useRef(true)
  const inFlight = useRef(false)
  const listRef = useRef(null)
  const headingRef = useRef(null)
  const focusAfterRevoke = useRef(null)

  const loadLinks = useCallback(async () => {
    try {
      const data = await listTeamInvites(teamId)
      if (!alive.current) return
      setLinks(Array.isArray(data) ? data : [])
      setLinksError(false)
    } catch {
      if (alive.current) setLinksError(true)
    }
  }, [teamId])

  useEffect(() => {
    alive.current = true
    loadLinks()
    return () => { alive.current = false }
  }, [loadLinks])

  const handleCreate = async (e) => {
    e?.preventDefault()
    if (inFlight.current || roles.length === 0) return
    const n = Number(maxUses)
    if (maxUses.trim() === '' || !Number.isInteger(n) || n < 1 || n > 100) {
      setError(MAX_USES_ERROR)
      return
    }
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await createInvite({ boardId: board.boardId, role, expiresInDays: Number(expiry), maxUses: n })
      if (!alive.current) return
      setCreated(result)
      setCopyNote(null)
      loadLinks()
    } catch (err) {
      if (alive.current) setError(err.message || 'Could not create the link.')
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  const handleCopy = async () => {
    const url = inviteUrl(created.token)
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(url)
      setCopyNote('Copied')
    } catch {
      linkRef.current?.focus()
      linkRef.current?.select()
      setCopyNote(COPY_FALLBACK)
    }
  }

  const handleRevoke = async (inviteId, index) => {
    if (inFlight.current) return
    inFlight.current = true
    setRevokeError(null)
    setBusy(true)
    try {
      await revokeInvite(inviteId)
      focusAfterRevoke.current = index
      await loadLinks()
    } catch (err) {
      if (alive.current) setRevokeError(err.message || 'Could not revoke the link.')
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  // After a revoke, focus goes to the next row's Revoke (or the one before it), else the list heading.
  useEffect(() => {
    if (busy || focusAfterRevoke.current === null) return
    const buttons = listRef.current?.querySelectorAll('[data-revoke]') ?? []
    const target = buttons[Math.min(focusAfterRevoke.current, buttons.length - 1)] ?? headingRef.current
    focusAfterRevoke.current = null
    target?.focus()
  }, [links, busy])

  const explanation = board?.canInviteDirectly
    ? `People who use this link will join ${teamName} immediately.`
    : "People who use this link will need a Team Leader's approval."

  const viewerOnly = roles.length > 0 && !roles.includes('MEMBER')
  const someWithheld = roles.length > 0 && ['MEMBER', 'VIEWER'].some(r => !roles.includes(r))

  return (
    <Modal
      title={`Invite to ${teamName}`}
      kicker={board?.name}
      label={`Invite to team ${teamName}`}
      onClose={onClose}
      busy={busy}
      as="form"
      onSubmit={handleCreate}
      footer={roles.length > 0
        ? <button type="submit" className="ui-btn is-primary" disabled={busy}>Create link</button>
        : <span className="ui-hint">You can't invite people to this team.</span>}
    >
      <div className="inv-stack">
        <p className="ui-hint inv-explain">{explanation}</p>

        <div className="ui-field">
          <label className="ui-label" htmlFor={ids.role}>Role</label>
          <select id={ids.role} className="ui-select" value={role} onChange={e => setRole(e.target.value)} disabled={busy}>
            {roles.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
          </select>
          {someWithheld && (
            <span className="ui-hint">
              Roles above yours aren't offered.{viewerOnly ? ' You can only share view access.' : ''}
            </span>
          )}
        </div>

        <div className="ui-field">
          <label className="ui-label" htmlFor={ids.expiry}>Link expires after</label>
          <select id={ids.expiry} className="ui-select" value={expiry} onChange={e => setExpiry(e.target.value)} disabled={busy}>
            {EXPIRY_DAYS.map(d => <option key={d} value={String(d)}>{d === 1 ? '1 day' : `${d} days`}</option>)}
          </select>
        </div>

        <div className="ui-field">
          <label className="ui-label" htmlFor={ids.max}>Maximum number of people</label>
          <input
            id={ids.max}
            className="ui-input"
            type="number"
            inputMode="numeric"
            value={maxUses}
            onChange={e => setMaxUses(e.target.value)}
            disabled={busy}
            aria-invalid={error === MAX_USES_ERROR || undefined}
          />
          {board?.canInviteDirectly && (
            <span className="ui-hint">Anyone with this link can join until it reaches its limit or expires.</span>
          )}
        </div>

        {error && <div className="ui-error" role="alert">{error}</div>}

        {created && (
          <section className="inv-created" aria-label="New link">
            <label className="ui-label" htmlFor={ids.link}>Invite link</label>
            <div className="inv-row">
              <input
                id={ids.link}
                ref={linkRef}
                className="ui-input"
                readOnly
                value={inviteUrl(created.token)}
                onFocus={e => e.target.select()}
              />
              <button type="button" className="ui-btn" onClick={handleCopy}>Copy</button>
            </div>
            <p className="inv-warn">Copy it now — this link will not be shown again.</p>
            <p className="ui-hint">Expires {formatDate(created.expiresAt)}</p>
          </section>
        )}

        {/* Mounted from the start so the note is announced when it appears. */}
        <p className="ui-hint" role="status" aria-live="polite">{copyNote}</p>

        <section aria-label="Active links">
          <h3 className="inv-heading" ref={headingRef} tabIndex={-1}>Active links for {teamName}</h3>
          {revokeError && <div className="ui-error" role="alert">{revokeError}</div>}
          {linksError && <p className="ui-hint">Could not load the links. Close this dialog and try again.</p>}
          {!linksError && links === null && <p className="ui-hint">Loading…</p>}
          {links && links.length === 0 && <p className="ui-hint">No active links yet.</p>}
          {links && links.length > 0 && (
            <ul className="inv-list" ref={listRef}>
              {links.map((l, i) => (
                <li key={l.inviteId} className="inv-item">
                  <span className="inv-item-main">
                    <strong>{roleLabel(l.role)}</strong> · by {l.createdBy?.userName ?? 'someone'}
                    <span className="ui-hint"> {l.useCount}/{l.maxUses} uses · Expires {formatDate(l.expiresAt)}</span>
                  </span>
                  <button
                    type="button"
                    className="ui-btn is-ghost is-danger"
                    data-revoke=""
                    onClick={() => handleRevoke(l.inviteId, i)}
                    disabled={busy}
                    aria-label={`Revoke link by ${l.createdBy?.userName ?? 'someone'}, ${roleLabel(l.role)}`}
                  >
                    Revoke
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  )
}
