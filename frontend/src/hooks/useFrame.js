import { useEffect, useRef } from 'react'

/**
 * Draws at most once per frame: the first call at once, later ones in the
 * same frame only as the last of them, at the next.
 */
export function useFrame() {
  const frame = useRef(null)
  const waiting = useRef(null)

  const paint = draw => {
    if (frame.current !== null) {
      waiting.current = draw
      return
    }
    draw()
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      const next = waiting.current
      waiting.current = null
      if (next) paint(next)
    })
  }

  /** Draws what is waiting now, and starts afresh. */
  const flush = () => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    const next = waiting.current
    waiting.current = null
    next?.()
  }

  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current) }, [])

  return { paint, flush }
}
