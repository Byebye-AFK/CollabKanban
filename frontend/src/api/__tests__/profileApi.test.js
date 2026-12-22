import { describe, test, expect, vi, beforeEach } from 'vitest'

const request = vi.fn()
vi.mock('../client', () => ({ request: (...a) => request(...a) }))

import { avatarUrl, getProfile, updateName, uploadAvatar, removeAvatar, withProfile } from '../profileApi'
import { normalizeWorkspace } from '../dashboardApi'
import { flattenBoards } from '../boardsApi'
import { API_BASE_URL } from '../config'

beforeEach(() => request.mockReset().mockResolvedValue({}))

test('avatarUrl prefixes the API origin and leaves none as null', () => {
  expect(avatarUrl('/avatars/t')).toBe(`${API_BASE_URL}/avatars/t`)
  expect(avatarUrl(null)).toBeNull()
  expect(avatarUrl(undefined)).toBeNull()
})

describe('requests', () => {
  test('call the profile endpoints', async () => {
    await getProfile()
    await updateName('Ann')
    await removeAvatar()
    expect(request.mock.calls).toEqual([
      ['/user/me'],
      ['/user/me', { method: 'PATCH', body: { name: 'Ann' } }],
      ['/user/me/avatar', { method: 'DELETE' }],
    ])
  })

  test('upload one multipart part named file', async () => {
    await uploadAvatar(new Blob(['x'], { type: 'image/jpeg' }))
    const [path, { method, body }] = request.mock.calls[0]
    expect([path, method]).toEqual(['/user/me/avatar', 'PUT'])
    expect([...body.keys()]).toEqual(['file'])
  })
})

describe('withProfile', () => {
  const user = { email: 'a@x.io', name: 'a' }

  test('adds name, id and picture without touching the email', () => {
    expect(withProfile(user, { userId: 1, name: 'Ann', email: 'A@x.io', avatarPath: null }))
      .toEqual({ email: 'a@x.io', name: 'Ann', userId: 1, avatarUrl: null })
  })

  test('returns the same object when nothing changes or the answer is unusable', () => {
    const merged = withProfile(user, { userId: 1, name: 'Ann', avatarPath: '/avatars/t' })
    expect(withProfile(merged, { userId: 1, name: 'Ann', avatarPath: '/avatars/t' })).toBe(merged)
    expect(withProfile(user, null)).toBe(user)
    expect(withProfile(user, {})).toBe(user)
  })
})

test('withProfile refuses another account', () => {
  const known = { email: 'a@x.io', name: 'Ann', userId: 1, avatarUrl: null }
  expect(withProfile(known, { userId: 2, name: 'Bob' })).toBe(known)
  expect(withProfile(known, { userId: 1, name: 'Bob', email: 'bob@x.io' })).toBe(known)
  expect(withProfile(known, { userId: 1, name: 'Annie', email: 'A@X.IO' }).name).toBe('Annie')
})

test('people keep their picture through normalising and flattening', () => {
  const ws = normalizeWorkspace({
    members: [{ userId: 1, userName: 'Ann', avatarPath: '/avatars/t' }, { userId: 2, userName: 'Dan', avatarPath: null }],
    boards: [{ boardId: 5, name: 'Sprint' }],
  })
  expect(ws.people[0].avatarUrl).toBe(`${API_BASE_URL}/avatars/t`)
  expect(ws.people[1].avatarUrl).toBeUndefined()
  expect(ws.members).toEqual(['Ann', 'Dan'])
  expect(flattenBoards([ws])[0].people).toBe(ws.people)
})
