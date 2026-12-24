import React from 'react'
import { TrashIcon } from '../shell/icons'
import { COLORS } from './objects'

const label = color => color[0] + color.slice(1).toLowerCase()

/**
 * What can be done to what is selected: read the one thing, colour its
 * shapes, or delete it. A viewer is given only `onDetails`.
 */
export default function SelectionBar({ count, shapes, busy, onDetails, onColor, onDelete }) {
  return (
    <div className="wb-selection" role="group" aria-label="Selection">
      <span className="wb-count">{count} selected</span>
      {onDetails && <button type="button" className="ui-btn" onClick={onDetails}>Details</button>}
      {onColor && shapes.length > 0 && (
        <div className="wb-swatches">
          {COLORS.map(color => (
            <button
              key={color}
              type="button"
              className={`wb-swatch c-${color.toLowerCase()}`}
              aria-label={label(color)}
              title={label(color)}
              aria-pressed={shapes.every(s => s.color === color)}
              onClick={() => onColor(color)}
              disabled={busy}
            />
          ))}
        </div>
      )}
      {onDelete && (
        <button type="button" className="ui-btn is-danger" onClick={onDelete} disabled={busy} aria-label="Delete selection">
          <TrashIcon size={12} />
          Delete
        </button>
      )}
    </div>
  )
}
