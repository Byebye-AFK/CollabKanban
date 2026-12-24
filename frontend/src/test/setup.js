import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { resetCardQueue } from '../hooks/cardQueue'

// Per-session UI state (such as whether the sidebar is open) must not leak
// from one test into the next.
afterEach(() => {
  sessionStorage.clear()
  // The card write queue is shared by the whole app.
  resetCardQueue()
})

// jsdom has no PointerEvent; a MouseEvent carrying pointerType is enough for
// tests of pointer-event handlers.
if (typeof window.PointerEvent === 'undefined') {
  class PointerEvent extends MouseEvent {
    constructor(type, init = {}) {
      super(type, init)
      this.pointerType = init.pointerType ?? ''
      this.pointerId = init.pointerId ?? 0
    }
  }
  window.PointerEvent = PointerEvent
  globalThis.PointerEvent = PointerEvent
}
