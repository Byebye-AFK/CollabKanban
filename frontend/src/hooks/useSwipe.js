import { useEffect, useRef } from 'react'

/** A swipe to open must start this close to the left edge of the screen. */
export const EDGE_ZONE_PX = 32
/** The shortest horizontal travel that counts as a swipe. */
export const MIN_SWIPE_PX = 50
/** A slower movement is a drag or a read, not a swipe. */
export const MAX_SWIPE_MS = 600
/** Horizontal travel must beat vertical by this much, or it was a scroll. */
const HORIZONTAL_RATIO = 1.5

/**
 * Decides what a finished touch movement means for the sidebar drawer.
 *
 * Opening only counts from the left edge, so swiping across a board's
 * columns still scrolls them. Closing counts anywhere while open.
 *
 * @returns {'open' | 'close' | null}
 */
export function classifySwipe({ dx, dy, dt, startX, isOpen }) {
  const isQuick = dt <= MAX_SWIPE_MS
  const isLongEnough = Math.abs(dx) >= MIN_SWIPE_PX
  const isHorizontal = Math.abs(dx) > Math.abs(dy) * HORIZONTAL_RATIO
  if (!isQuick || !isLongEnough || !isHorizontal) return null

  if (dx > 0 && !isOpen && startX <= EDGE_ZONE_PX) return 'open'
  if (dx < 0 && isOpen) return 'close'
  return null
}

/**
 * Opens and closes the drawer with touch swipes.
 *
 * Touch events, not pointer events, so a mouse on desktop never swipes,
 * and the end of a gesture still arrives after the browser starts
 * scrolling (pointer events would be cancelled there).
 */
export function useSwipe({ isOpen, onOpen, onClose }) {
  const start = useRef(null)
  // The listeners are attached once; the latest state is read through a ref.
  const latest = useRef({ isOpen, onOpen, onClose })
  latest.current = { isOpen, onOpen, onClose }

  useEffect(() => {
    const onTouchStart = (e) => {
      const touch = e.touches?.[0]
      start.current = touch ? { x: touch.clientX, y: touch.clientY, t: Date.now() } : null
    }
    const onTouchEnd = (e) => {
      const touch = e.changedTouches?.[0]
      const from = start.current
      start.current = null
      if (!touch || !from) return

      const action = classifySwipe({
        dx: touch.clientX - from.x,
        dy: touch.clientY - from.y,
        dt: Date.now() - from.t,
        startX: from.x,
        isOpen: latest.current.isOpen,
      })
      if (action === 'open') latest.current.onOpen()
      if (action === 'close') latest.current.onClose()
    }

    document.addEventListener('touchstart', onTouchStart, { passive: true })
    document.addEventListener('touchend', onTouchEnd, { passive: true })
    return () => {
      document.removeEventListener('touchstart', onTouchStart)
      document.removeEventListener('touchend', onTouchEnd)
    }
  }, [])
}
