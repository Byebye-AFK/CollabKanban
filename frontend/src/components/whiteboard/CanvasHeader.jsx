import React from 'react'

/** Title, how much is already on the board, and the way out. */
export default function CanvasHeader({ items, canEdit, isLive, onClearFinished, onClose }) {
  const pushed = items.filter(i => i.card).length
  const hasFinished = items.some(i => i.card?.status === 'DONE')
  return (
    <header className="wb-head">
      <h2 className="wb-title">Whiteboard</h2>
      {items.length > 0 && <span className="wb-count">{pushed} of {items.length} on the board</span>}
      {!isLive && <span className="wb-count">Offline: changes by others may not appear yet</span>}
      <div className="wb-head-actions">
        {canEdit && hasFinished && (
          <button type="button" className="ui-btn is-ghost" onClick={onClearFinished}>Clear finished</button>
        )}
        <button type="button" className="ui-btn" onClick={onClose}>Close</button>
      </div>
    </header>
  )
}
