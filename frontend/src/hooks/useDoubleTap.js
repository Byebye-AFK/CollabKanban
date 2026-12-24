import { useRef } from 'react'

const WITHIN_MS = 400
const WITHIN_PX = 24

/**
 * Two taps on one thing, by mouse, finger or pen. The browser's own
 * double-click is not used, as it does not come reliably from touch.
 */
export function useDoubleTap(onDoubleTap) {
  const last = useRef(null)

  return (key, at, event) => {
    const before = last.current
    const now = Date.now()
    const isSecond = before?.key === key && now - before.time < WITHIN_MS
      && Math.hypot(at.x - before.at.x, at.y - before.at.y) < WITHIN_PX
    last.current = isSecond ? null : { key, at, time: now }
    if (!isSecond) return
    // A finger's imitation mouse events follow, and would take focus back
    // from what opens. Opening may remove the touched element, so this is
    // put on it rather than on the stage.
    if (event.pointerType === 'touch') {
      event.target.addEventListener('touchend', e => e.preventDefault(), { once: true, passive: false })
    }
    onDoubleTap(key)
  }
}
