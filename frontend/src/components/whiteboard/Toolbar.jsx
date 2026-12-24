import React from 'react'
import { PlusIcon } from '../shell/icons'

export const TOOLS = [
  { id: 'select', label: 'Select' },
  { id: 'note', label: 'Note' },
  { id: 'text', label: 'Text' },
  { id: 'box', label: 'Box' },
  { id: 'arrow', label: 'Arrow' },
]

/** The editor's tools. Viewers have none, so it is not drawn for them. */
export default function Toolbar({ tool, onTool, several, onSeveral, onAddCards, onUndo, onRedo, canUndo, canRedo }) {
  return (
    <div className="wb-toolbar" role="toolbar" aria-label="Whiteboard tools">
      <div className="wb-tools">
        {TOOLS.map(t => (
          <button
            key={t.id}
            type="button"
            className={`ui-btn${tool === t.id ? ' is-on' : ''}`}
            aria-pressed={tool === t.id}
            onClick={() => onTool(t.id)}
          >
            {t.label}
          </button>
        ))}
        <button
          type="button"
          className={`ui-btn${several ? ' is-on' : ''}`}
          aria-pressed={several}
          onClick={onSeveral}
          title="Tap things to select them, or drag across an area"
        >
          Select several
        </button>
      </div>
      <button type="button" className="ui-btn" onClick={onAddCards}>
        <PlusIcon size={12} />
        Add cards
      </button>
      <div className="wb-tools">
        <button type="button" className="ui-btn" onClick={onUndo} disabled={!canUndo} title="Undo (Ctrl or ⌘ + Z)">
          Undo
        </button>
        <button type="button" className="ui-btn" onClick={onRedo} disabled={!canRedo} title="Redo (Ctrl or ⌘ + Shift + Z)">
          Redo
        </button>
      </div>
    </div>
  )
}
