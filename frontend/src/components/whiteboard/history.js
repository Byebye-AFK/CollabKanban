/**
 * The undo and redo stacks, as plain data. An entry is one of
 * - `{ type: 'layout', changes: [{ key, before, after }] }`, places and sizes
 * - `{ type: 'edit', changes: [{ key, before, after }] }`, text, colour, names
 * - `{ type: 'create' | 'delete', objects: [{ key, data }], arrows: [{ key, from, to }] }`
 * where keys are those of objects.js.
 */

const LIMIT = 100

export const emptyHistory = () => ({ undo: [], redo: [] })

let lastId = 0

/** The entry with an id of its own, which it keeps when its keys are remapped. */
export const identify = entry => ({ ...entry, id: ++lastId })

/** A new action: it can be undone, and nothing can be redone any more. */
export const record = (history, entry) => ({
  undo: [...history.undo, entry.id ? entry : identify(entry)].slice(-LIMIT),
  redo: [],
})

export const forget = (history, id) => ({
  undo: history.undo.filter(e => e.id !== id),
  redo: history.redo.filter(e => e.id !== id),
})

/** Takes `key` out of every entry that would delete it or change its words. */
export function strip(history, key) {
  const clean = entry => {
    if (entry.type === 'layout') return entry
    const without = list => list.filter(o => o.key !== key)
    const next = entry.objects
      ? { ...entry, objects: without(entry.objects) }
      : { ...entry, changes: without(entry.changes) }
    const left = next.objects ? next.objects.length + next.arrows.length : next.changes.length
    return left > 0 ? next : null
  }
  return { undo: history.undo.map(clean).filter(Boolean), redo: history.redo.map(clean).filter(Boolean) }
}

/** The newest entry of one stack, and the history without it. */
export const takeFrom = (history, side) => [
  history[side].at(-1),
  { ...history, [side]: history[side].slice(0, -1) },
]

/** `entry` with the keys in `ids` (old to new) swapped. */
export function remapEntry(entry, ids) {
  const id = key => ids.get(key) ?? key
  return {
    ...entry,
    ...(entry.changes && { changes: entry.changes.map(c => ({ ...c, key: id(c.key) })) }),
    ...(entry.objects && { objects: entry.objects.map(o => ({ ...o, key: id(o.key) })) }),
    ...(entry.arrows && { arrows: entry.arrows.map(a => ({ key: id(a.key), from: id(a.from), to: id(a.to) })) }),
  }
}

export const remap = (history, ids) => ({
  undo: history.undo.map(e => remapEntry(e, ids)),
  redo: history.redo.map(e => remapEntry(e, ids)),
})
