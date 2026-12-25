import { useRef, useState } from 'react'
import { keyOf, shapeObject } from '../components/whiteboard/objects'

/**
 * The one open text editor on a shape. What is typed is only replaced when
 * the person asks for the latest; a shape removed meanwhile keeps its place
 * (`held`) until the editor is closed.
 *
 * @param {Function} save `(base, changes)`, rejecting with the server's error
 * @param {Function} onClosed `(key)`
 */
export function useShapeEditor(shapes, save, onClosed) {
  const [draft, setDraft] = useState(null)
  const sending = useRef(null)

  const key = draft ? keyOf('shape', draft.base.id) : null
  const latest = draft && shapes.find(s => s.id === draft.base.id)
  const isDirty = draft !== null && draft.text !== draft.base.text

  const change = values => setDraft(prev => prev && { ...prev, ...values })

  /** Does nothing while another editor holds unsaved text. */
  const open = shape => setDraft(prev => (prev && prev.text !== prev.base.text
    ? prev
    : { base: shape, text: shape.text ?? '' }))

  const close = () => {
    if (!draft) return
    onClosed(key)
    setDraft(null)
  }

  /** Resolves to true when nothing typed is left unsaved. */
  const submit = () => {
    if (sending.current) return sending.current
    if (!draft) return Promise.resolve(true)
    if (!latest) return Promise.resolve(!isDirty)
    const { base, text } = draft
    if (text === base.text) {
      close()
      return Promise.resolve(true)
    }
    change({ saving: true, error: null })
    const isSame = prev => prev?.base.id === base.id
    sending.current = save(base, { text })
      .then(() => {
        onClosed(key)
        setDraft(prev => (isSame(prev) ? null : prev))
        return true
      }, (err) => {
        setDraft(prev => (isSame(prev)
          ? { ...prev, saving: false, conflict: err.status === 409, error: err.message || 'Could not save.' }
          : prev))
        return false
      })
      .finally(() => { sending.current = null })
    return sending.current
  }

  const loadLatest = () => latest && change({
    base: latest, text: latest.text ?? '', conflict: false, error: null,
  })

  return {
    draft,
    key,
    held: draft ? shapeObject(draft.base) : null,
    isGone: draft !== null && !latest,
    isDirty,
    open,
    change,
    close,
    submit,
    /** Leaving by the keyboard: save, or just close what can no longer be saved. */
    commit: () => (draft && !latest ? close() : submit()),
    loadLatest,
  }
}
