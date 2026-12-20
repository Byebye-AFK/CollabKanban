import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
import { savePendingBoard, takePendingBoard, readUrlIntent, readPendingInvite, clearPendingInvite } from '../urlIntent'

const TOKEN = 'abcDEF1234567890_-xyz'
const KEY = 'kanban_pending_invite'

function go(url) {
  window.history.replaceState({}, '', url)
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  go('/')
})
afterEach(() => vi.useRealTimers())

describe('readUrlIntent', () => {
  test('/ gives none', () => {
    expect(readUrlIntent()).toEqual({ type: 'none' })
  })

  test('unknown paths give none', () => {
    go('/something/else')
    expect(readUrlIntent()).toEqual({ type: 'none' })
  })

  test('/oauth2/callback gives oauth and leaves the URL alone', () => {
    go('/oauth2/callback#token=abc')
    expect(readUrlIntent()).toEqual({ type: 'oauth' })
    expect(window.location.pathname).toBe('/oauth2/callback')
    expect(window.location.hash).toBe('#token=abc')
  })

  test.each([['/board/42', 42], ['/board/42/', 42], ['/board/1', 1]])('%s gives board %i', (path, id) => {
    go(path)
    expect(readUrlIntent()).toEqual({ type: 'board', boardId: id })
  })

  test.each(['/board/0', '/board/-3', '/board/abc', '/board/1.5', '/board/', '/board/12/x', '/board/99999999999999999999'])(
    '%s is not a board intent', (path) => {
      go(path)
      expect(readUrlIntent()).toEqual({ type: 'none' })
    })

  test('/invite#token stores the invite and strips the address bar', () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_700_000_000_000)
    go(`/invite#${TOKEN}`)
    expect(readUrlIntent()).toEqual({ type: 'invite', token: TOKEN })
    expect(JSON.parse(sessionStorage.getItem(KEY))).toEqual({ token: TOKEN, savedAt: 1_700_000_000_000 })
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(window.location.pathname).toBe('/')
    expect(window.location.hash).toBe('')
  })

  test.each([
    ['too short', 'a'.repeat(19)],
    ['too long', 'a'.repeat(129)],
    ['bad characters', 'a'.repeat(19) + '!'],
    ['empty', ''],
  ])('invite with %s token is invalid and not stored', (_, token) => {
    go(`/invite#${token}`)
    expect(readUrlIntent()).toEqual({ type: 'invalid-invite' })
    expect(sessionStorage.getItem(KEY)).toBeNull()
    expect(window.location.pathname).toBe('/')
  })

  test('accepts the 20 and 128 character boundaries', () => {
    go(`/invite#${'a'.repeat(20)}`)
    expect(readUrlIntent().type).toBe('invite')
    go(`/invite#${'b'.repeat(128)}`)
    expect(readUrlIntent().type).toBe('invite')
  })

  test('still reports the invite when storage is blocked', () => {
    go(`/invite#${TOKEN}`)
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    expect(readUrlIntent()).toEqual({ type: 'invite', token: TOKEN })
    spy.mockRestore()
  })
})

describe('pending invite', () => {
  test('is null when nothing is saved', () => {
    expect(readPendingInvite()).toBeNull()
  })

  test('returns a fresh token', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ token: TOKEN, savedAt: Date.now() - 59 * 60 * 1000 }))
    expect(readPendingInvite()).toBe(TOKEN)
  })

  test('expires after an hour and clears the entry', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ token: TOKEN, savedAt: Date.now() - 60 * 60 * 1000 }))
    expect(readPendingInvite()).toBeNull()
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('discards corrupt or malformed entries', () => {
    sessionStorage.setItem(KEY, 'not json')
    expect(readPendingInvite()).toBeNull()
    expect(sessionStorage.getItem(KEY)).toBeNull()
    sessionStorage.setItem(KEY, JSON.stringify({ token: 5, savedAt: 'x' }))
    expect(readPendingInvite()).toBeNull()
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('clearPendingInvite removes it', () => {
    sessionStorage.setItem(KEY, JSON.stringify({ token: TOKEN, savedAt: Date.now() }))
    clearPendingInvite()
    expect(readPendingInvite()).toBeNull()
  })
})

describe('pending board', () => {
  beforeEach(() => sessionStorage.clear())

  test('round-trips once and is cleared by reading', () => {
    savePendingBoard(12)
    expect(sessionStorage.getItem('kanban_pending_board')).toBe('12')
    expect(takePendingBoard()).toBe(12)
    expect(takePendingBoard()).toBeNull()
  })

  test('ignores garbage', () => {
    sessionStorage.setItem('kanban_pending_board', 'abc')
    expect(takePendingBoard()).toBeNull()
    sessionStorage.setItem('kanban_pending_board', '-4')
    expect(takePendingBoard()).toBeNull()
  })
})
