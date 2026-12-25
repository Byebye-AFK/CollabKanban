import { useRef, useState } from 'react'
import * as h from '../components/whiteboard/history'
import { Outdated, Partial, replay } from '../components/whiteboard/replay'

/**
 * Undo and redo of this person's own actions. An entry that no longer fits,
 * or that the server refuses, is reported and dropped.
 *
 * @param {object} latest ref holding what useWhiteboard returned last
 * @param {Function} onReplayed `(keys)`, what to select afterwards
 */
export function useCanvasHistory(latest, message, onReplayed) {
  const history = useRef(h.emptyHistory())
  const busy = useRef(false)
  const [, setVersion] = useState(0)

  const set = next => {
    history.current = next
    setVersion(v => v + 1)
  }

  const run = async (side) => {
    if (busy.current) return
    const [entry, rest] = h.takeFrom(history.current, side)
    if (!entry) return
    busy.current = true
    set(rest)
    const isUndo = side === 'undo'
    try {
      const { ids, keys, arrows } = await replay(latest.current, entry, isUndo)
      const done = h.remapEntry(arrows ? { ...entry, arrows } : entry, ids)
      const next = h.remap(history.current, ids)
      const other = isUndo ? 'redo' : 'undo'
      set({ ...next, [other]: [...next[other], done] })
      onReplayed(keys)
      message.done(isUndo ? 'Undone.' : 'Redone.')
    } catch (err) {
      if (err instanceof Partial) return keepRest(side, entry, err)
      const why = `Someone else changed that since, so it cannot be ${isUndo ? 'undone' : 'redone'}.`
      message.fail(err instanceof Outdated ? { message: why } : err, `Could not ${side} that.`)
    } finally {
      busy.current = false
    }
  }

  /** Part was brought back: that part can be taken away, the rest tried again. */
  const keepRest = (side, entry, { cause, ids, done, rest }) => {
    const other = side === 'undo' ? 'redo' : 'undo'
    const next = h.remap(history.current, ids)
    const made = h.identify(h.remapEntry({ ...entry, ...done }, ids))
    set({
      ...next,
      [side]: [...next[side], h.remapEntry({ ...entry, ...rest }, ids)],
      [other]: ids.size > 0 ? [...next[other], made] : next[other],
    })
    message.fail({ message: `Only part of that could be done: ${cause.message}. Try ${side} again to finish.` })
  }

  return {
    /** Returns the entry's id, for `forget`. */
    record: entry => {
      const identified = h.identify(entry)
      set(h.record(history.current, identified))
      return identified.id
    },
    forget: id => set(h.forget(history.current, id)),
    strip: key => set(h.strip(history.current, key)),
    undo: () => run('undo'),
    redo: () => run('redo'),
    canUndo: history.current.undo.length > 0,
    canRedo: history.current.redo.length > 0,
  }
}
