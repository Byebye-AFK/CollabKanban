import React from 'react'
import SelectionBar from './SelectionBar'
import { CloseIcon } from '../shell/icons'

/** What floats over the top of the canvas: the selection, errors and hints. */
export default function Notices({ model, canEdit, onDismissed }) {
  const { message, selected, objects, tool, arrowFrom } = model
  const shapes = selected.map(k => objects.get(k)).filter(o => o?.type === 'shape').map(o => o.data)
  // Cards have their own dialog; everything else with words can be read here.
  const one = selected.length === 1 ? objects.get(selected[0]) : null
  const readable = one && !one.data.card ? one.key : null
  const { isBulkBusy } = model.actions
  return (
    <div className="wb-top">
      {(canEdit ? selected.length > 0 : readable) && (
        <SelectionBar
          count={selected.length}
          shapes={shapes}
          busy={isBulkBusy}
          onDetails={readable ? () => model.setDetails(readable) : undefined}
          onColor={canEdit ? color => model.actions.recolour(shapes, color) : undefined}
          onDelete={canEdit ? () => model.remove(selected) : undefined}
        />
      )}
      {tool === 'arrow' && (
        <p className="wb-hint">
          {arrowFrom ? 'Now pick where the arrow goes.' : 'Drag from one thing to another, or pick the start.'}
        </p>
      )}
      {message.error && (
        <div className="ui-error wb-error" role="alert">
          <span>{message.error}</span>
          <button
            type="button"
            className="ui-iconbtn is-sm"
            onClick={() => { message.dismiss(); onDismissed() }}
            aria-label="Dismiss message"
          >
            <CloseIcon size={12} />
          </button>
        </div>
      )}
    </div>
  )
}
