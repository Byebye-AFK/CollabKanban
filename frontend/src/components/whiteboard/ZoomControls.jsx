import React from 'react'

export default function ZoomControls({ viewport }) {
  return (
    <div className="wb-zoom" role="group" aria-label="Zoom">
      <button type="button" className="ui-btn" onClick={() => viewport.zoomBy(-1)} aria-label="Zoom out">-</button>
      <span className="wb-zoom-value">{Math.round(viewport.view.zoom * 100)}%</span>
      <button type="button" className="ui-btn" onClick={() => viewport.zoomBy(1)} aria-label="Zoom in">+</button>
      <button type="button" className="ui-btn" onClick={viewport.fit}>Fit</button>
    </div>
  )
}
