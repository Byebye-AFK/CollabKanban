import React, { useEffect, useState } from 'react'
import { getMyJoinRequests } from '../../api/invitesApi'
import './invites.css'

/** The caller's open and declined join requests; hidden when there are none. */
export default function MyRequests() {
  const [items, setItems] = useState([])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const data = await getMyJoinRequests()
        if (alive && Array.isArray(data)) setItems(data)
      } catch {
        // The section is a nicety; stay hidden.
      }
    })()
    return () => { alive = false }
  }, [])

  if (items.length === 0) return null
  return (
    <section className="inv-mine" aria-labelledby="my-requests-title">
      <h2 id="my-requests-title" className="inv-heading">Your requests</h2>
      <ul className="inv-list">
        {items.map(r => (
          <li key={r.requestId} className="inv-item">
            {r.status === 'PENDING'
              ? `Waiting for approval to join ${r.teamName}`
              : `${r.teamName}: a Team Leader declined your request`}
          </li>
        ))}
      </ul>
    </section>
  )
}
