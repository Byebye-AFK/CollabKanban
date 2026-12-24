import React from 'react'
import World from './World'

/** The dotted surface, and the transform everything on it is drawn under. */
export default function Stage({ stageRef, view, handlers, tool, several, onFocus, ...world }) {
  return (
    <div
      ref={stageRef}
      className={`wb-stage is-tool-${tool}${several ? ' is-several' : ''}`}
      data-testid="wb-stage"
      role="application"
      aria-label="Canvas"
      tabIndex={0}
      style={{
        backgroundSize: `${24 * view.zoom}px ${24 * view.zoom}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
      onFocus={onFocus}
      // A picture would otherwise start the browser's own drag.
      onDragStart={e => e.preventDefault()}
      // The browser scrolls a focused child into view; panning does that here.
      onScroll={e => { e.currentTarget.scrollLeft = 0; e.currentTarget.scrollTop = 0 }}
      {...handlers}
    >
      <div
        className="wb-world"
        data-testid="wb-world"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }}
      >
        <World {...world} />
      </div>
    </div>
  )
}
