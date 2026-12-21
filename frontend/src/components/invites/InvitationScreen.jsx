import React, { useEffect, useRef, useState } from 'react'
import { previewInvite, acceptInvite, JOIN_DECLINED_MESSAGE } from '../../api/invitesApi'
import { clearPendingInvite } from '../../api/urlIntent'
import { roleLabel } from '../../api/roleLabels'
import './invites.css'

const MESSAGES = {
  DECLINED: JOIN_DECLINED_MESSAGE,
  EXPIRED: 'This link has expired. Ask for a new one.',
  INVALID: 'This link no longer works. Ask for a new one.',
  LIMITED: 'This team has too many pending requests right now. Try again later.',
}

const isTeamId = value => Number.isInteger(value) && value > 0

/**
 * The page a person lands on after signing in with an invite link.
 * Nothing is joined until they press Join.
 *
 * The stored token is cleared only once accept has answered with an outcome
 * (a 401, network error or 429 keeps it), when the preview says the link is
 * dead, and when the person leaves by an exit button. "Use a different
 * account" keeps it so the invite survives the next sign-in.
 */
export default function InvitationScreen({ token, user, onOpenBoard, onWaiting, onDashboard, onUseDifferentAccount }) {
  const [preview, setPreview] = useState(null)
  const [message, setMessage] = useState(null) // final outcome text
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const alive = useRef(true)
  const inFlight = useRef(false)
  const headingRef = useRef(null)
  // Callbacks are read through a ref so the preview effect depends on the token alone.
  const handlers = useRef({})
  handlers.current = { onOpenBoard, onWaiting, onDashboard }

  useEffect(() => {
    alive.current = true
    return () => { alive.current = false }
  }, [])

  /** Acts on an accept answer. Returns true when the screen was left. */
  const handleAccepted = (result, fallbackPreview) => {
    clearPendingInvite()
    switch (result?.outcome) {
      case 'JOINED':
      case 'ALREADY_MEMBER':
        handlers.current.onOpenBoard?.(result.boardId ?? fallbackPreview?.boardId)
        return
      case 'PENDING':
        if (isTeamId(result.teamId)) {
          handlers.current.onWaiting?.({
            teamId: result.teamId,
            teamName: fallbackPreview?.teamName,
            boardId: result.boardId ?? fallbackPreview?.boardId,
          })
          return
        }
        setMessage('We could not find your request. Please open the link again.')
        return
      default:
        setMessage(MESSAGES[result?.outcome] ?? MESSAGES.INVALID)
    }
  }

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    previewInvite(token)
      .then(async (p) => {
        if (cancelled) return
        const outcome = p?.outcome
        // Nothing more can be done with the link once the person has seen one of these.
        if (['INVALID', 'EXPIRED', 'ALREADY_MEMBER', 'DECLINED'].includes(outcome)) clearPendingInvite()
        if (outcome === 'PENDING') {
          if (isTeamId(p.teamId)) {
            clearPendingInvite()
            handlers.current.onWaiting?.({ teamId: p.teamId, teamName: p.teamName, boardId: p.boardId })
            return
          }
          // Older servers omit the team id. Accepting a pending link returns the same request.
          if (inFlight.current) return
          inFlight.current = true
          try {
            const result = await acceptInvite(token)
            if (cancelled) return
            handleAccepted(result, p)
          } catch (err) {
            if (cancelled) return
            setError(err.message || 'Could not check this invitation.')
          } finally {
            inFlight.current = false
          }
          setLoading(false)
          return
        }
        setPreview(p)
        setLoading(false)
      })
      .catch((err) => {
        if (cancelled) return
        setError(err.message || 'Could not check this invitation.')
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [token, attempt]) // eslint-disable-line react-hooks/exhaustive-deps -- handleAccepted only reads refs and setters

  const leave = fn => () => { clearPendingInvite(); fn?.() }

  const handleJoin = async () => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await acceptInvite(token)
      if (alive.current) handleAccepted(result, preview)
    } catch (err) {
      // 401, 429 or a network failure: the invite is kept so Join can be retried.
      if (alive.current) setError(err.message || 'Could not join. Please try again.')
    } finally {
      inFlight.current = false
      if (alive.current) setBusy(false)
    }
  }

  const dashboardButton = (
    <button type="button" className="ui-btn is-primary" onClick={leave(handlers.current.onDashboard)}>Go to dashboard</button>
  )

  let viewKey
  let title
  let body
  if (loading) {
    viewKey = 'loading'
    title = 'Checking your invitation…'
    body = null
  } else if (message) {
    viewKey = 'message'
    title = message
    body = <div className="inv-actions">{dashboardButton}</div>
  } else if (!preview) {
    viewKey = 'error'
    title = "We couldn't check this invitation"
    body = (
      <>
        <div className="ui-error" role="alert">{error}</div>
        <div className="inv-actions">
          <button type="button" className="ui-btn is-primary" onClick={() => setAttempt(a => a + 1)}>Try again</button>
          <button type="button" className="ui-btn" onClick={onUseDifferentAccount}>Use a different account</button>
          <button type="button" className="ui-btn is-ghost" onClick={leave(onDashboard)}>Go to dashboard</button>
        </div>
      </>
    )
  } else if (preview.outcome === 'READY') {
    viewKey = 'ready'
    title = `You're invited to ${preview.boardName} (${preview.teamName}) as ${roleLabel(preview.role)}.`
    body = (
      <>
        <p>Signed in as {user?.email}.</p>
        {!preview.joinsDirectly && <p>A Team Leader will need to approve your request.</p>}
        {error && <div className="ui-error" role="alert">{error}</div>}
        <div className="inv-actions">
          <button type="button" className="ui-btn is-primary" onClick={handleJoin} disabled={busy}>Join</button>
          <button type="button" className="ui-btn" onClick={onUseDifferentAccount} disabled={busy}>Use a different account</button>
        </div>
      </>
    )
  } else if (preview.outcome === 'ALREADY_MEMBER') {
    viewKey = 'member'
    title = `You're already on ${preview.teamName}.`
    body = (
      <div className="inv-actions">
        <button type="button" className="ui-btn is-primary" onClick={leave(() => onOpenBoard?.(preview.boardId))}>Open board</button>
        <button type="button" className="ui-btn" onClick={leave(onDashboard)}>Go to dashboard</button>
      </div>
    )
  } else {
    viewKey = `outcome-${preview.outcome}`
    title = MESSAGES[preview.outcome] ?? MESSAGES.INVALID
    body = <div className="inv-actions">{dashboardButton}</div>
  }

  // When the view changes, a screen-reader user lands on its heading.
  useEffect(() => { headingRef.current?.focus() }, [viewKey])

  return (
    <div className="inv-screen">
      <section className="inv-card" aria-busy={loading || busy} aria-label="Invitation">
        <h1 ref={headingRef} tabIndex={-1}>{title}</h1>
        {body}
      </section>
    </div>
  )
}
