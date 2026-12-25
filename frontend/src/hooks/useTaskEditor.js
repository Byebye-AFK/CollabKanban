import { useRef, useState } from 'react'
import { cleanLine } from '../api/whiteboardApi'
import { itemObject } from '../components/whiteboard/objects'

const hasChanges = draft => draft !== null
  && (draft.name !== draft.base.name || draft.description !== (draft.base.description ?? ''))

/**
 * The one open task form. What is typed is only replaced when the person
 * asks for the latest. A task removed while being edited keeps its place
 * (`held`) until the form closes.
 *
 * @param {Function} save `(base, changes)`, rejecting with the server's error
 * @param {Function} onClosed `(itemId)`, after a cancel or a save
 */
export function useTaskEditor(items, save, onClosed) {
  const [draft, setDraft] = useState(null)
  const sending = useRef(null)

  const change = values => setDraft(prev => prev && { ...prev, ...values })

  const open = item => setDraft({ base: item, name: item.name, description: item.description ?? '' })

  const close = () => {
    onClosed(draft.base.id)
    setDraft(null)
  }

  /** Resolves to true when nothing typed is left unsaved. */
  const submit = () => {
    if (sending.current) return sending.current
    const { base, name, description } = draft
    if (!cleanLine(name)) return Promise.resolve(false)
    const changes = {
      ...(name !== base.name && { name: cleanLine(name) }),
      ...(description !== (base.description ?? '') && { description: description.trim() }),
    }
    if (Object.keys(changes).length === 0) {
      close()
      return Promise.resolve(true)
    }
    change({ saving: true, error: null })
    const isSame = prev => prev?.base.id === base.id
    sending.current = save(base, changes)
      .then(() => {
        onClosed(base.id)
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

  const latest = draft && items.find(i => i.id === draft.base.id)
  const loadLatest = () => latest && change({
    base: latest, name: latest.name, description: latest.description ?? '', conflict: false, error: null,
  })

  return {
    draft,
    key: draft ? `item:${draft.base.id}` : null,
    held: draft ? itemObject(draft.base) : null,
    isGone: draft !== null && !latest,
    isDirty: hasChanges(draft),
    open,
    change,
    close,
    submit,
    loadLatest,
  }
}
