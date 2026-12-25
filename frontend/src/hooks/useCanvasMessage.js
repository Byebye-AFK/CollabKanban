import { useEffect, useState } from 'react'

/** What a message about a task was raised against. Moving it is no change. */
const stateOf = (items, id) => {
  const item = items.find(i => i.id === id)
  if (!item) return 'gone'
  const { x, y, ...rest } = item
  return JSON.stringify(rest)
}

/**
 * The canvas's one error message and its spoken announcements. A message
 * can be dismissed, and goes on the next successful action or when its task
 * changes or goes.
 */
export function useCanvasMessage(items) {
  const [error, setError] = useState(null)
  // Numbered, so that the same words are put in afresh and spoken again.
  const [announcement, setAnnouncement] = useState({ text: '', n: 0 })

  useEffect(() => {
    if (error?.itemId === undefined) return
    const now = stateOf(items, error.itemId)
    if (error.seen === undefined) setError({ ...error, seen: now })
    else if (error.seen !== now) setError(null)
  }, [items, error])

  return {
    error: error?.message ?? null,
    announcement,
    fail: (err, fallback, itemId) => setError({ message: err?.message || fallback, itemId }),
    done: (text) => {
      setError(null)
      if (text) setAnnouncement(now => ({ text, n: now.n + 1 }))
    },
    dismiss: () => setError(null),
  }
}
