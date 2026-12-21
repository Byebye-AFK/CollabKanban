import React, { useEffect, useRef, useState } from 'react'
import { getJoinStatus, JOIN_DECLINED_MESSAGE } from '../../api/invitesApi'
import './invites.css'

const POLL_MS = 30000
const FAILURES_BEFORE_NOTICE = 3

const TITLES = {
  PENDING: 'Waiting for approval',
  DECLINED: 'Request declined',
  NONE: 'Request expired',
  BROKEN: 'Something went wrong',
}

/**
 * Shown after a join request is filed. Checks at once, then every 30 s while
 * the tab is visible, until someone decides. Refuses to poll without a real team id.
 */
export default function WaitingScreen({ teamId, teamName, boardId, onJoined, onDashboard }) {
  const valid = Number.isInteger(teamId) && teamId > 0
  const [state, setState] = useState(valid ? 'PENDING' : 'BROKEN')
  const [stuck, setStuck] = useState(null) // message when checks keep failing
  const handlers = useRef({ onJoined })
  handlers.current = { onJoined }
  const headingRef = useRef(null)

  useEffect(() => {
    if (!valid) return undefined
    let timer = null
    let stopped = false
    let failures = 0

    function stop() { if (timer) { clearInterval(timer); timer = null } }
    const finish = (next) => { stopped = true; stop(); setState(next) }

    const check = async () => {
      try {
        const { status } = (await getJoinStatus(teamId)) ?? {}
        if (stopped) return
        failures = 0
        setStuck(null)
        if (status === 'JOINED') { stopped = true; stop(); handlers.current.onJoined?.(boardId) }
        else if (status === 'DECLINED' || status === 'NONE') finish(status)
      } catch (err) {
        if (stopped) return
        if (err?.status === 400 || err?.status === 403) {
          stopped = true
          stop()
          setStuck('We can no longer check this request. Please go to your dashboard.')
          return
        }
        failures += 1
        if (failures >= FAILURES_BEFORE_NOTICE) setStuck("Couldn't check just now. We'll keep trying.")
      }
    }
    const start = () => { if (!timer && !stopped) timer = setInterval(check, POLL_MS) }
    const onVisibility = () => {
      if (document.hidden) stop()
      else if (!stopped) { check(); start() }
    }

    if (!document.hidden) { check(); start() }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stopped = true
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [teamId, boardId, valid])

  useEffect(() => { if (state !== 'PENDING') headingRef.current?.focus() }, [state])

  const text = {
    DECLINED: JOIN_DECLINED_MESSAGE,
    NONE: 'Your request expired.',
    BROKEN: 'We could not find your request. Please go to your dashboard.',
    PENDING: `Waiting for a Team Leader of ${teamName} to approve your request.`,
  }[state]

  return (
    <div className="inv-screen">
      <section className="inv-card" aria-label="Waiting for approval">
        <h1 ref={headingRef} tabIndex={-1}>{TITLES[state]}</h1>
        <p>{text}</p>
        {stuck && <p role="status">{stuck}</p>}
        <div className="inv-actions">
          <button type="button" className="ui-btn is-primary" onClick={onDashboard}>Go to dashboard</button>
        </div>
      </section>
    </div>
  )
}
