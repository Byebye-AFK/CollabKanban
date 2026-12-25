import React, { useId, useState } from 'react'
import { PlusIcon } from '../shell/icons'
import { parseTasks, tasksProblem } from '../../api/whiteboardApi'

/**
 * The box tasks are typed or pasted into. Enter adds; several pasted lines
 * are added at once. Text leaves the box when sent and comes back if the
 * server refuses it, so nothing typed is lost.
 */
export default function AddBox({ inputRef, onAdd }) {
  const [text, setText] = useState('')
  const [error, setError] = useState(null)
  const errorId = useId()

  const submit = async (value) => {
    const names = parseTasks(value)
    const problem = tasksProblem(names)
    if (problem) {
      setText(value)
      setError(problem)
      return
    }
    setError(null)
    if (names.length === 0) return
    setText('')
    try {
      await onAdd(names)
    } catch (err) {
      setText(typed => (typed ? `${value}\n${typed}` : value))
      setError(err.message || 'Could not add to the whiteboard.')
    }
  }

  const handlePaste = (e) => {
    const pasted = e.clipboardData.getData('text')
    if (parseTasks(pasted).length < 2) return
    e.preventDefault()
    const { selectionStart, selectionEnd } = e.target
    const before = text.slice(0, selectionStart)
    // The paste starts its own line, so it does not glue onto a half-typed task.
    const gap = before && !before.endsWith('\n') ? '\n' : ''
    submit(before + gap + pasted + text.slice(selectionEnd))
  }

  const handleKeyDown = (e) => {
    // With something typed, Escape only leaves the box: closing would lose it.
    if (e.key === 'Escape' && text) {
      e.preventDefault()
      e.target.blur()
    }
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
    e.preventDefault()
    submit(text)
  }

  return (
    <div className="wb-add">
      {error && <div className="ui-error" id={errorId} role="alert">{error}</div>}
      <div className="wb-add-row">
        <textarea
          ref={inputRef}
          className="ui-textarea wb-add-input"
          rows={Math.min(text.split('\n').length, 4)}
          value={text}
          onChange={e => { setText(e.target.value); setError(null) }}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          placeholder="Add a task, or paste a list"
          aria-label="Add tasks, one per line"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <button
          type="button"
          className="ui-btn"
          onClick={() => { inputRef.current.focus(); submit(text) }}
          disabled={!text.trim()}
        >
          <PlusIcon size={12} />
          Add
        </button>
      </div>
    </div>
  )
}
