import React, { useState } from 'react'
import Modal from '../ui/Modal'

/** How many cards one request may place. */
const MAX_CARDS = 100

/**
 * A searchable list of the board's cards that are not on the whiteboard.
 * @param {{card, column}[]} cards those not already placed
 * @param {Function} onAdd `(cardIds)`, rejecting with the server's error
 */
export default function CardPicker({ cards, onAdd, onClose }) {
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState(() => new Set())
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const wanted = query.trim().toLowerCase()
  const shown = cards.filter(c => c.card.title.toLowerCase().includes(wanted))
  // A card that left the list since it was ticked is not sent.
  const ids = cards.map(c => c.card.cardId).filter(id => chosen.has(id))

  const toggle = id => {
    setError(null)
    setChosen(now => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }

  const submit = async (e) => {
    e.preventDefault()
    if (ids.length === 0 || busy) return
    if (ids.length > MAX_CARDS) {
      setError(`You can add up to ${MAX_CARDS} cards at a time. You picked ${ids.length}.`)
      return
    }
    setBusy(true)
    try {
      await onAdd(ids)
      onClose()
    } catch (err) {
      setError(err.message || 'Could not add those cards.')
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Add cards"
      as="form"
      onSubmit={submit}
      onClose={onClose}
      busy={busy}
      footer={(
        <>
          <button type="button" className="ui-btn is-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="ui-btn is-primary" disabled={ids.length === 0 || busy}>
            {busy ? 'Adding…' : `Add ${ids.length || ''} ${ids.length === 1 ? 'card' : 'cards'}`.replace('  ', ' ')}
          </button>
        </>
      )}
    >
      <input
        type="search"
        className="ui-input"
        value={query}
        onChange={e => setQuery(e.target.value)}
        placeholder="Search cards"
        aria-label="Search cards"
      />
      {cards.length === 0 && <p className="ui-hint">Every card on this board is already on the whiteboard.</p>}
      {cards.length > 0 && shown.length === 0 && <p className="ui-hint">No cards match.</p>}
      <ul className="wb-picker">
        {shown.map(({ card, column }) => (
          <li key={card.cardId}>
            <label>
              <input type="checkbox" checked={chosen.has(card.cardId)} onChange={() => toggle(card.cardId)} />
              <span className="wb-picker-title">{card.title}</span>
              <span className="wb-picker-column">{column.name}</span>
            </label>
          </li>
        ))}
      </ul>
      {error && <div className="ui-error" role="alert">{error}</div>}
    </Modal>
  )
}
