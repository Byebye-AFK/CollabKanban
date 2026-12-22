import React, { useEffect, useId, useRef, useState } from 'react'
import Modal from '../ui/Modal'
import Avatar from '../Avatar'
import { useLivePerson } from '../../context/profileContext'
import { canManageTeam, canDeleteTeam, REASONS } from '../../api/capabilities'
import { TEAM_ROLE_OPTIONS } from '../../api/roleLabels'
import './teams.css'

/**
 * Who is on a team, and what each person may do.
 *
 * Anyone who can see the team sees the list. Team Leaders and workspace
 * managers (the server's canManageTeam flag) also get a role select and
 * a Remove button per person; everyone gets "Leave team" on their own
 * row. Controls you may not use stay visible and carry their reason.
 *
 * The callbacks return promises. A rejection (for example the server's
 * 409 "A team needs at least one Team Leader…") is shown inline and the
 * dialog stays open.
 */
const normEmail = e => (typeof e === 'string' ? e.trim().toLowerCase() : '')

/**
 * Is this member the signed-in user? The server's `me` (matched by id)
 * is authoritative; the token's email is only a fallback when `me` is
 * missing, and an empty email never matches anything.
 */
export function isSelf(member, me, selfEmail) {
  if (me?.userId != null) return member.userId === me.userId
  const mine = normEmail(selfEmail)
  return mine !== '' && normEmail(member.email) === mine
}

export default function TeamMembersModal({
  team,
  selfEmail,
  onChangeRole,
  onRemove,
  onDeleteTeam,
  onClose,
}) {
  const [busy, setBusy] = useState(false)
  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    return () => { aliveRef.current = false }
  }, [])
  const [error, setError] = useState(null)
  const roleReasonId = useId()
  const removeReasonId = useId()
  const deleteReasonId = useId()

  const live = useLivePerson()
  const mayManage = canManageTeam(team)
  const mayDelete = canDeleteTeam(team)

  const run = async (action) => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch (err) {
      if (aliveRef.current) setError(err.message || 'That did not work.')
    }
    if (aliveRef.current) setBusy(false)
  }

  return (
    <Modal
      title={`People in ${team.name}`}
      kicker={team.workspaceName}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button
            type="button"
            className="ui-btn is-danger"
            onClick={() => { if (mayDelete && !busy) onDeleteTeam?.(team) }}
            aria-disabled={!mayDelete || busy || undefined}
            title={mayDelete ? undefined : REASONS.deleteTeam}
            aria-describedby={mayDelete ? undefined : deleteReasonId}
          >
            Delete team
          </button>
          {!mayDelete && <span id={deleteReasonId} className="sr-only">{REASONS.deleteTeam}</span>}
          <button type="button" className="ui-btn is-ghost" onClick={() => { if (!busy) onClose?.() }}>Close</button>
        </>
      }
    >
      {team.members.length === 0 ? (
        <p className="tms-empty">No one is on {team.name} yet.</p>
      ) : (
        <ul className="tms-people tms-manage">
          {team.members.map(live).map(m => {
            const self = isSelf(m, team.me, selfEmail)
            return (
              <li key={m.userId ?? m.name} className="tms-person tms-member-row">
                <Avatar name={m.name} src={m.avatarUrl} size={22} decorative />
                <span className="tms-person-text">
                  <span className="tms-person-name">{m.name}{self ? ' (you)' : ''}</span>
                  {m.email && <span className="tms-person-email">{m.email}</span>}
                </span>

                <select
                  className="ui-select tms-role-select"
                  aria-label={`Role for ${m.name}`}
                  value={m.role ?? ''}
                  disabled={!mayManage || busy}
                  title={mayManage ? undefined : REASONS.changeRole}
                  aria-describedby={mayManage ? undefined : roleReasonId}
                  onChange={e => run(() => onChangeRole(m.userId, e.target.value))}
                >
                  {!m.role && <option value="" disabled>Role unknown</option>}
                  {TEAM_ROLE_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>

                {self ? (
                  <button
                    type="button"
                    className="ui-btn is-ghost"
                    disabled={busy}
                    onClick={() => run(() => onRemove(m.userId, { leaving: true }))}
                  >
                    Leave team
                  </button>
                ) : (
                  <button
                    type="button"
                    className="ui-btn is-ghost"
                    aria-label={`Remove ${m.name}`}
                    aria-disabled={!mayManage || busy || undefined}
                    title={mayManage ? undefined : REASONS.removePeople}
                    aria-describedby={mayManage ? undefined : removeReasonId}
                    onClick={() => { if (mayManage) run(() => onRemove(m.userId)) }}
                  >
                    Remove
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {!mayManage && (
        <>
          <span id={roleReasonId} className="sr-only">{REASONS.changeRole}</span>
          <span id={removeReasonId} className="sr-only">{REASONS.removePeople}</span>
          <p className="ui-hint">Only Team Leaders and workspace managers can add people, change roles or remove them.</p>
        </>
      )}

      {error && <div className="ui-error" role="alert">{error}</div>}
    </Modal>
  )
}
