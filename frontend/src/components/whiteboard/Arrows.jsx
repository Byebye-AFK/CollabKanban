import React, { memo, useId } from 'react'
import ArrowLines from './ArrowLines'
import { clipToRect } from './geometry'

const Arrow = memo(function Arrow({ arrow, selected, canEdit, marker }) {
  return (
    <g
      className={`wb-arrow${selected ? ' is-selected' : ''}`}
      data-key={arrow.key}
      tabIndex={0}
      role={canEdit ? 'button' : 'img'}
      aria-pressed={canEdit ? selected : undefined}
      aria-label={arrow.name}
    >
      <ArrowLines ends={arrow.ends} marker={marker} />
    </g>
  )
})

/**
 * The arrows, under notes and tasks. Each is a focusable thing with its two
 * ends in its name. `draft` is the line of an arrow being drawn.
 */
export default function Arrows({ arrows, selection, canEdit, draft }) {
  const marker = `wb-head-${useId().replace(/:/g, '')}`
  const start = draft && clipToRect(draft.from, draft.to)
  return (
    <svg className="wb-arrows" width="1" height="1">
      <defs>
        <marker id={marker} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="12" markerHeight="12" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0 0 10 5 0 10z" />
        </marker>
      </defs>
      {arrows.map(arrow => (
        <Arrow key={arrow.key} arrow={arrow} selected={selection.has(arrow.key)} canEdit={canEdit} marker={marker} />
      ))}
      {draft && (
        <line className="wb-arrow-draft" x1={start.x} y1={start.y} x2={draft.to.x} y2={draft.to.y} markerEnd={`url(#${marker})`} />
      )}
    </svg>
  )
}
