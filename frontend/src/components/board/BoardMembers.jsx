import React, { useCallback, useId, useRef, useState } from 'react'
import Avatar from '../Avatar'
import { PlusIcon } from '../shell/icons'
import { useDismiss } from '../../hooks/useDismiss'
import { useLivePerson } from '../../context/profileContext'
import { roleLabel } from '../../api/roleLabels'
import { isSelf } from '../teams/TeamMembersModal'

/**
 * Who is on this board's team, in the header.
 *
 * A stack of avatars (with a +N chip past the limit) that opens a list
 * of everyone with their email and what they may do. When the caller may
 * manage the team there is an "Add people" button beside it and a Remove
 * button on everyone else's row; leaving a team is on the Teams page. The
 * list closes on Escape or a click elsewhere.
 *
 * `onRemove(userId)` returns a promise; a rejection is shown in the list.
 */
const MAX_AVATARS = 4
const AVATAR_SIZE = 22
/** Avatars left in the header on small screens (see board.css). */
const MAX_NARROW = 2

export default function BoardMembers({
  teamName,
  members = [],
  me,
  selfEmail,
  onAddPeople,
  addPeopleDisabledReason,
  onRemove,
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const triggerRef = useRef(null)
  const rootRef = useRef(null)
  const listId = useId()
  const reasonId = useId()
  const close = useCallback(() => setOpen(false), [])
  useDismiss(rootRef, open, close)

  const live = useLivePerson()
  const people = members.map(live)

  const shown = people.slice(0, MAX_AVATARS)
  const overflow = members.length - shown.length
  const noun = members.length === 1 ? 'member' : 'members'

  const remove = async (person) => {
    if (busy) return
    if (!window.confirm(
      `Remove ${person.name} from the ${teamName} team?\n\n`
      + 'Unless they manage the workspace, they lose access to this team\'s boards. '
      + 'If this is their only team, they also leave the workspace and need a new invite to come back.'
    )) return
    setBusy(true)
    setError(null)
    try {
      await onRemove(person.userId)
      // The button that had focus went with the row. Focus that has since
      // moved elsewhere on the page stays there.
      const focused = document.activeElement
      if (focused === document.body || rootRef.current?.contains(focused)) triggerRef.current?.focus()
    } catch (err) {
      setError(err.message || 'Could not remove this person.')
      setOpen(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="brd-members" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="brd-members-btn"
        aria-label={`${teamName} team, ${members.length} ${noun}`}
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => { setError(null); setOpen(o => !o) }}
      >
        <span className="ui-avatars">
          {shown.map(m => <Avatar key={m.userId ?? m.name} name={m.name} src={m.avatarUrl} size={AVATAR_SIZE} decorative />)}
          {members.length > MAX_NARROW && (
            <span className="ui-avatar is-more brd-more-narrow" style={{ '--size': `${AVATAR_SIZE}px` }} aria-hidden="true">
              +{members.length - MAX_NARROW}
            </span>
          )}
          {overflow > 0 && (
            <span className="ui-avatar is-more brd-more-wide" style={{ '--size': `${AVATAR_SIZE}px` }} aria-hidden="true">
              +{overflow}
            </span>
          )}
        </span>
      </button>

      {open && (
        <div className="ui-menu brd-members-pop" id={listId}>
          <div className="ui-menu-label">{teamName}</div>
          {members.length === 0 ? (
            <p className="brd-members-empty">No members yet.</p>
          ) : (
            <ul className="brd-members-list">
              {people.map(m => {
                const self = isSelf(m, me, selfEmail)
                return (
                  <li key={m.userId ?? m.name} className="brd-members-item">
                    <Avatar name={m.name} src={m.avatarUrl} size={AVATAR_SIZE} decorative />
                    <span className="brd-members-text">
                      <span className="brd-members-name">{m.name}{self ? ' (you)' : ''}</span>
                      {m.email && <span className="brd-members-email">{m.email}</span>}
                    </span>
                    {roleLabel(m.role) && <span className="brd-members-role">{roleLabel(m.role)}</span>}
                    {onRemove && !self && m.userId != null && (
                      <button
                        type="button"
                        className="ui-btn is-danger brd-members-remove"
                        aria-label={`Remove ${m.name}`}
                        aria-disabled={busy || undefined}
                        onClick={() => remove(m)}
                      >
                        Remove
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
          {error && <div className="ui-error" role="alert">{error}</div>}
        </div>
      )}

      {!onAddPeople && addPeopleDisabledReason && (
        <>
          <button
            type="button"
            className="ui-btn is-ghost"
            aria-disabled="true"
            onClick={e => e.preventDefault()}
            title={addPeopleDisabledReason}
            aria-describedby={reasonId}
          >
            <PlusIcon size={12} />
            <span>Add people</span>
          </button>
          <span id={reasonId} className="sr-only">{addPeopleDisabledReason}</span>
        </>
      )}
      {onAddPeople && (
        <button type="button" className="ui-btn is-ghost" onClick={onAddPeople}>
          <PlusIcon size={12} />
          <span>Add people</span>
        </button>
      )}
    </div>
  )
}
