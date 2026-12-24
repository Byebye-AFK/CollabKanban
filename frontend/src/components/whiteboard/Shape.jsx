import React, { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { MAX_TEXT } from '../../api/whiteboardApi'
import { placeStyle } from './objects'

const CORNERS = ['nw', 'ne', 'sw', 'se']

function Editor({ editor }) {
  const ref = useRef(null)
  const { draft, isGone } = editor
  useEffect(() => { ref.current?.focus({ preventScroll: true }) }, [])

  const onKeyDown = (e) => {
    // Escape keeps what was typed; Discard is the way to drop it.
    if (e.key === 'Escape') {
      e.preventDefault()
      editor.commit()
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      editor.submit()
    }
  }

  return (
    // Leaving for one of the editor's own buttons is not leaving.
    <div className="wb-editor" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) editor.submit() }}>
      <textarea
        ref={ref}
        className="wb-shape-input"
        aria-label="Text"
        value={draft.text}
        maxLength={MAX_TEXT}
        readOnly={draft.saving}
        onChange={e => editor.change({ text: e.target.value })}
        onKeyDown={onKeyDown}
      />
      {(isGone || draft.error) && (
        <div className="wb-editor-note" data-nodrag>
          <div className="ui-error" role="alert">{isGone ? 'Someone else removed this.' : draft.error}</div>
          {draft.conflict && !isGone && (
            <button type="button" className="ui-btn" onClick={editor.loadLatest}>Load the latest</button>
          )}
          <button type="button" className="ui-btn" onClick={editor.close}>Discard</button>
        </div>
      )}
    </div>
  )
}

/** A note, a piece of text or a box. `editor` is given while it is being typed in. */
function Shape({ object, selected, selectedId, resizable, editor }) {
  const { data, kind } = object
  const textRef = useRef(null)
  const [isLong, setLong] = useState(false)
  useLayoutEffect(() => {
    const text = textRef.current
    setLong(Boolean(text) && text.scrollHeight > text.clientHeight)
  }, [data.text, object.width, object.height, editor])
  return (
    <div
      role="group"
      className={`wb-obj wb-shape is-${kind.toLowerCase()} c-${data.color.toLowerCase()}${selected ? ' is-selected' : ''}${isLong ? ' is-long' : ''}`}
      style={placeStyle(object)}
      data-key={object.key}
      tabIndex={0}
      aria-label={object.name}
      aria-describedby={selected ? selectedId : undefined}
    >
      {editor ? <Editor editor={editor} /> : <div className="wb-shape-text" ref={textRef}>{data.text}</div>}
      {resizable && CORNERS.map(corner => (
        <span key={corner} className={`wb-handle is-${corner}`} data-handle={corner} aria-hidden="true" />
      ))}
    </div>
  )
}

export default memo(Shape)
