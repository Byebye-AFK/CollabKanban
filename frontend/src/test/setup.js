import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'

// Per-session UI state (such as whether the sidebar is open) must not leak
// from one test into the next.
afterEach(() => {
  sessionStorage.clear()
})
