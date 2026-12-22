import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const ann = { email: 'Ann@x.io' }
const bob = { email: 'bob@x.io' }
let api

// Each import is a fresh page load, with nothing remembered in memory.
const reload = async () => { vi.resetModules(); api = await import('../guideApi') }

beforeEach(async () => { localStorage.clear(); await reload() })
afterEach(() => vi.restoreAllMocks())

describe('guideApi', () => {
  test('remembers each part per user across page loads', async () => {
    api.setGuideSeen(ann, 'home')
    await reload()
    expect(api.hasSeenGuide({ email: 'ann@x.io' }, 'home')).toBe(true)
    expect(api.hasSeenGuide(ann, 'board')).toBe(false)
    expect(api.hasSeenGuide(bob, 'home')).toBe(false)
  })

  test('can offer a part again without touching the others', () => {
    api.setGuideSeen(ann, 'home')
    api.setGuideSeen(ann, 'board')
    api.setGuideSeen(ann, 'board', false)
    expect(api.hasSeenGuide(ann, 'board')).toBe(false)
    expect(api.hasSeenGuide(ann, 'home')).toBe(true)
  })

  test('shows once per page load when storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(api.hasSeenGuide(ann, 'home')).toBe(false)
    api.setGuideSeen(ann, 'home')
    expect(api.hasSeenGuide(ann, 'home')).toBe(true)
  })

  test('treats malformed storage as nothing seen', () => {
    localStorage.setItem(api.GUIDE_KEY, '[1')
    expect(api.hasSeenGuide(ann, 'home')).toBe(false)
  })
})
