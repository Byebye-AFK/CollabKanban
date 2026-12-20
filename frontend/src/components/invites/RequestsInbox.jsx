import React, { useCallback, useEffect, useRef, useState } from 'react'
import Modal from '../ui/Modal'
import { listJoinRequests, approveJoinRequest, rejectJoinRequest } from '../../api/invitesApi'
import { roleLabel } from '../../api/roleLabels'
import './invites.css'

const CONFLICT = 'Someone else already decided this request'
const GONE = 'That request is no longer pending.'
const ROLES = ['MEMBER', 'VIEWER']

function Row({ item, disabled, onApprove, onDecline }) {
  const [role, setRole] = useState(item.requestedRole)
  const name = item.user?.userName ?? 'this person'
  return (
    <li className="inv-request">
      <span><strong>{name}</strong> <span className="ui-hint">{item.user?.userEmail}</span></span>
      <span className="ui-hint">
        {item.invitedBy?.userName ? `Invited by ${item.invitedBy.userName}` : 'Invited by link'}
        {item.boardName ? ` · via ${item.boardName}` : ''}
      </span>
      <span className="inv-request-actions">
        <select
          className="ui-select"
          aria-label={`Role for ${name}`}
          value={role}
          onChange={e => setRole(e.target.value)}
          disabled={disabled}
        >
          {ROLES.map(r => <option key={r} value={r}>{roleLabel(r)}</option>)}
        </select>
        <button type="button" className="ui-btn is-primary" disabled={disabled} aria-label={`Approve ${name}`} onClick={() => onApprove(item, role)}>Approve</button>
        <button type="button" className="ui-btn" disabled={disabled} aria-label={`Decline ${name}`} onClick={() => onDecline(item)}>Decline</button>
      </span>
    </li>
  )
}

/**
 * Join requests waiting for a Team Leader, per team. Every decision sends the
 * version it saw, so a request someone else just decided answers 409.
 */
export default function RequestsInbox({ teams, onClose, onChanged }) {
  const [lists, setLists] = useState({}) // teamId -> requests | null (loading) | 'error'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const alive = useRef(true)
  const inFlight = useRef(false)

  const teamsRef = useRef(teams)
  teamsRef.current = teams
  const teamKey = teams.map(t => t.id).join(',')
  const load = useCallback(async () => {
    const entries = await Promise.all(teamsRef.current.map(async (t) => {
      try {
        const data = await listJoinRequests(t.id)
        return [t.id, Array.isArray(data) ? data : []]
      } catch {
        return [t.id, 'error']
      }
    }))
    if (alive.current) setLists(Object.fromEntries(entries))
  }, [teamKey]) // eslint-disable-line react-hooks/exhaustive-deps -- teamKey stands for the team ids; the list itself is read through teamsRef

  useEffect(() => {
    alive.current = true
    load()
    return () => { alive.current = false }
  }, [load])

  const decide = async (call) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      try {
        await call()
      } catch (err) {
        if (!alive.current) return
        const gone = err.status === 409 || err.status === 404
        setError(
          err.status === 409 ? CONFLICT
            : err.status === 404 ? GONE
              : (err.message || 'Could not save that decision.'),
        )
        if (!gone) return
      }
      await load()
      onChanged?.()
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  const approve = (item, role) => decide(() => approveJoinRequest(item.requestId, { role, version: item.version }))
  const decline = (item) => decide(() => rejectJoinRequest(item.requestId, { version: item.version }))

  const multiple = teams.length > 1

  return (
    <Modal title="Join requests" onClose={onClose} busy={busy}>
      <div className="inv-stack">
        {error && <div className="ui-error" role="alert">{error}</div>}
        {teams.map(t => {
          const list = lists[t.id]
          return (
            <section key={t.id} aria-label={`Requests for ${t.name}`}>
              {multiple && <h3 className="inv-heading">{t.name}</h3>}
              {list === undefined && <p className="ui-hint">Loading…</p>}
              {list === 'error' && <div className="ui-error" role="alert">Could not load the requests.</div>}
              {Array.isArray(list) && list.length === 0 && <p className="ui-hint">No requests waiting.</p>}
              {Array.isArray(list) && list.length > 0 && (
                <ul className="inv-list">
                  {list.map(item => (
                    <Row key={`${item.requestId}-${item.version}`} item={item} disabled={busy} onApprove={approve} onDecline={decline} />
                  ))}
                </ul>
              )}
            </section>
          )
        })}
      </div>
    </Modal>
  )
}
