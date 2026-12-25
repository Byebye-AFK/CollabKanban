import { useEffect, useRef } from 'react'
import { clampCoord, clampSize } from '../components/whiteboard/geometry'

/** How long after the last arrow key the new place is saved. */
export const NUDGE_PAUSE_MS = 500

/**
 * Moving (or, for one shape with Alt, resizing) with the arrow keys. What is
 * pressed shows at once and is saved in one go after a pause, or by `flush`.
 */
export function useNudge(setPreview, onMove) {
  const pending = useRef(null)
  const commit = useRef(onMove)
  commit.current = onMove

  /** Saves what is waiting; resolves once the server has answered. */
  const flush = () => {
    const now = pending.current
    if (!now) return null
    pending.current = null
    clearTimeout(now.timer)
    const changes = [...now.places].map(([key, after]) => ({ key, before: now.starts.get(key), after }))
    setPreview(new Map())
    return commit.current(changes)
  }

  const nudge = (objects, dx, dy, isResize) => {
    const keys = objects.map(o => o.key).join()
    if (pending.current && pending.current.keys !== keys) flush()
    const starts = pending.current?.starts ?? new Map(objects.map(
      ({ key, x, y, width, height }) => [key, { x, y, width, height }],
    ))
    const places = new Map([...starts].map(([key, start]) => {
      const now = pending.current?.places.get(key) ?? start
      return [key, isResize
        ? { ...now, width: clampSize(now.width + dx), height: clampSize(now.height + dy) }
        : { ...now, x: clampCoord(now.x + dx), y: clampCoord(now.y + dy) }]
    }))
    clearTimeout(pending.current?.timer)
    pending.current = { keys, starts, places, timer: setTimeout(flush, NUDGE_PAUSE_MS) }
    setPreview(places)
  }

  const flushRef = useRef(flush)
  flushRef.current = flush
  // Closing the canvas must not lose what was just pressed.
  useEffect(() => () => { flushRef.current() }, [])

  return { nudge, flush, isPending: () => pending.current !== null }
}
