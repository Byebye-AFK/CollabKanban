import { describe, test, expect } from 'vitest'
import { classifySwipe, EDGE_ZONE_PX, MIN_SWIPE_PX, MAX_SWIPE_MS } from '../useSwipe'

const swipe = (overrides) => ({ dx: 120, dy: 4, dt: 200, startX: 10, isOpen: false, ...overrides })

describe('classifySwipe', () => {
  test('opens on a quick rightward swipe that starts at the left edge', () => {
    expect(classifySwipe(swipe())).toBe('open')
  })

  test('ignores a rightward swipe that starts away from the edge', () => {
    expect(classifySwipe(swipe({ startX: EDGE_ZONE_PX + 1 }))).toBeNull()
  })

  test('closes on a leftward swipe anywhere while open', () => {
    expect(classifySwipe(swipe({ dx: -120, startX: 400, isOpen: true }))).toBe('close')
  })

  test('does not close when already closed', () => {
    expect(classifySwipe(swipe({ dx: -120, startX: 400 }))).toBeNull()
  })

  test('does not open when already open', () => {
    expect(classifySwipe(swipe({ isOpen: true }))).toBeNull()
  })

  test('ignores a swipe shorter than the minimum distance', () => {
    expect(classifySwipe(swipe({ dx: MIN_SWIPE_PX - 1 }))).toBeNull()
  })

  test('ignores a swipe slower than the time limit', () => {
    expect(classifySwipe(swipe({ dt: MAX_SWIPE_MS + 1 }))).toBeNull()
  })

  test('ignores a mostly vertical movement, which is a scroll', () => {
    expect(classifySwipe(swipe({ dx: 80, dy: 70 }))).toBeNull()
  })
})
