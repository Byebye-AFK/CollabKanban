import { useRef } from 'react'
import { keyOf } from '../components/whiteboard/objects'

const pick = (from, names) => Object.fromEntries(names.map(name => [name, from[name] ?? '']))

/**
 * Edits of one task or shape go one after another, and the version is read
 * when each is sent, so two of this person's own writes never collide.
 *
 * @param {object} latest ref holding what useWhiteboard returned last
 */
export function useWriteTurns(latest) {
  const turns = useRef(new Map())
  // Which version each of our writes made from which: `key@from` to `to`.
  const versions = useRef(new Map())
  const saved = useRef(new Map())

  const inTurn = (key, send) => {
    const before = turns.current.get(key)
    const run = before ? before.then(send) : send()
    const tail = run.then(() => {}, () => {})
    turns.current.set(key, tail)
    tail.then(() => { if (turns.current.get(key) === tail) turns.current.delete(key) })
    return run
  }

  /** The object as last seen, or as we last saved it, whichever is newer. */
  const newest = (type, id) => {
    const list = type === 'item' ? latest.current.items : latest.current.shapes
    const shown = list.find(one => one.id === id)
    const mine = saved.current.get(keyOf(type, id))
    return mine && shown && mine.version > shown.version ? mine : shown
  }

  /**
   * Saves changes to one task or shape; resolves to the history change, or
   * null when there was nothing to do. With `onNewest` the change applies to
   * whatever is there (a colour). Without, it was made against `base`, so a
   * newer version by somebody else still refuses it (words).
   */
  const save = (type, base, changes, { onNewest = false, ...options } = {}) => {
    const key = keyOf(type, base.id)
    return inTurn(key, async () => {
      const current = (onNewest && newest(type, base.id)) || base
      const names = Object.keys(changes)
      if (onNewest && names.every(name => current[name] === changes[name])) return null
      let { version } = current
      while (!onNewest && versions.current.has(`${key}@${version}`)) {
        version = versions.current.get(`${key}@${version}`)
      }
      const send = type === 'item' ? latest.current.update : latest.current.updateShape
      const result = await send(base.id, { ...changes, version }, options)
      if (result?.version !== undefined) {
        versions.current.set(`${key}@${version}`, result.version)
        saved.current.set(key, result)
      }
      return { key, before: pick(current, names), after: pick(result ?? changes, names) }
    })
  }

  /** Resolves once nothing is waiting for any of `keys`; null if nothing is. */
  const settled = keys => {
    const waiting = keys.map(k => turns.current.get(k)).filter(Boolean)
    return waiting.length > 0 ? Promise.all(waiting) : null
  }

  return { save, newest, settled }
}
