import React, { useId } from 'react'
import { colorFor } from '../shell/palette'
import { GLYPHS, Icon, PlusIcon } from '../shell/icons'
import { canManageTeam, REASONS } from '../../api/capabilities'
import { teamAccessLabel } from '../../api/roleLabels'
import { pendingLabel } from '../../api/invitesApi'

/**
 * One team as a list row, sharing the board row's columns so the two
 * libraries read as one system.
 *
 * Where a board shows completion, a team shows its size — a meter scaled
 * against the largest team on the page, so the bars compare teams to
 * each other rather than to an invented ceiling.
 */
const STAGGER_MS = 30

function memberLabel(count) {
  if (count === 0) return 'No members yet'
  return `${count} member${count === 1 ? '' : 's'}`
}

export default function TeamCard({ team, index = 0, largest = 1, onAddMembers, onManage, onReviewRequests }) {
  const { name, workspaceName, memberCount } = team
  const reasonId = useId()
  const mayManage = canManageTeam(team)
  const pending = Number(team.pendingRequests) || 0

  const color = colorFor(workspaceName)
  const share = Math.round((memberCount / largest) * 100)

  return (
    <article
      className="lib-card tms-card ui-in"
      style={{ '--in': `${index * STAGGER_MS}ms` }}
      aria-label={`${name} in ${workspaceName}, ${memberLabel(memberCount)}`}
    >
      <span className="lib-icon" aria-hidden="true"><Icon paths={GLYPHS.teams} size={15} /></span>

      <h4 className="lib-name" title={name}>{name}</h4>
      <span className="ui-chip lib-ws-chip">
        <i style={{ '--c': color }} aria-hidden="true" />
        {workspaceName}
      </span>

      <span className="tms-count">
        {memberCount}
        <i>{memberCount === 1 ? 'member' : 'members'}</i>
      </span>

      {/* Rests at its true width and only animates in, so the meter is
          never wrong if the animation is skipped or never starts. */}
      <span className="tms-meter" title={`${memberLabel(memberCount)} — largest team here has ${largest}`}>
        <i style={{ '--w': `${share}%`, '--md': `${200 + index * STAGGER_MS}ms` }} />
      </span>

      <span className="lib-meta tms-role">{teamAccessLabel(team)}</span>

      <span className="tms-actions">
        {pending > 0 && onReviewRequests && (
          <button
            type="button"
            className="inv-badge"
            aria-label={`${pendingLabel(pending)} for ${name}`}
            title="Review requests"
            onClick={() => onReviewRequests(team)}
          >
            {pending}
          </button>
        )}
        {onManage && (
          <button
            type="button"
            className="ui-btn is-ghost tms-add"
            onClick={() => onManage(team)}
            aria-label={`People in ${name}`}
          >
            People
          </button>
        )}
        {/* The page decides whether the dialog exists; whether this
            person may use it is the server's flag. A refused control
            stays visible and says why. */}
        {onAddMembers && (
          <>
            <button
              type="button"
              className="ui-btn is-ghost tms-add"
              onClick={() => { if (mayManage) onAddMembers(team) }}
              aria-disabled={!mayManage || undefined}
              title={mayManage ? undefined : REASONS.addPeople}
              aria-describedby={mayManage ? undefined : reasonId}
              aria-label={`Add members to ${name}`}
            >
              <PlusIcon size={12} /> Add
            </button>
            {!mayManage && <span id={reasonId} className="sr-only">{REASONS.addPeople}</span>}
          </>
        )}
        {!onAddMembers && !onManage && <span className="lib-star-gap" />}
      </span>
    </article>
  )
}
