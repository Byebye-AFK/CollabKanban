import { describe, test, expect, vi, beforeEach } from 'vitest'

const request = vi.fn()
vi.mock('../client', () => ({ request: (...a) => request(...a) }))

import {
  createInvite, previewInvite, acceptInvite, listTeamInvites, revokeInvite,
  listJoinRequests, approveJoinRequest, rejectJoinRequest, getJoinStatus,
  getMyJoinRequests, inviteUrl, totalPendingRequests,
} from '../invitesApi'

beforeEach(() => request.mockReset().mockResolvedValue({}))

describe('invitesApi', () => {
  test('createInvite posts the board, role, expiry and max uses', async () => {
    await createInvite({ boardId: 5, role: 'MEMBER', expiresInDays: 7, maxUses: 25 })
    expect(request).toHaveBeenCalledWith('/invites', {
      method: 'POST', body: { boardId: 5, role: 'MEMBER', expiresInDays: 7, maxUses: 25 },
    })
  })

  test('preview and accept send the token in the body, never in the path', async () => {
    await previewInvite('tok_123')
    await acceptInvite('tok_123')
    expect(request).toHaveBeenNthCalledWith(1, '/invites/preview', { method: 'POST', body: { token: 'tok_123' } })
    expect(request).toHaveBeenNthCalledWith(2, '/invites/accept', { method: 'POST', body: { token: 'tok_123' } })
    for (const [path] of request.mock.calls) expect(path).not.toContain('tok_123')
  })

  test('team links, revoke and join request reads use the contract paths', async () => {
    await listTeamInvites(7)
    await revokeInvite(9)
    await listJoinRequests(7)
    await getJoinStatus(7)
    await getMyJoinRequests()
    expect(request.mock.calls).toEqual([
      ['/teams/7/invites'],
      ['/invites/9', { method: 'DELETE' }],
      ['/teams/7/join-requests'],
      ['/join-requests/status?teamId=7'],
      ['/join-requests/mine'],
    ])
  })

  test('approve sends role and version; reject sends version', async () => {
    await approveJoinRequest(3, { role: 'VIEWER', version: 4 })
    await rejectJoinRequest(3, { version: 4 })
    expect(request).toHaveBeenNthCalledWith(1, '/join-requests/3/approve', { method: 'POST', body: { role: 'VIEWER', version: 4 } })
    expect(request).toHaveBeenNthCalledWith(2, '/join-requests/3/reject', { method: 'POST', body: { version: 4 } })
  })

  test('inviteUrl puts the token in the fragment on this origin', () => {
    expect(inviteUrl('abc')).toBe(`${window.location.origin}/invite#abc`)
  })

  test('totalPendingRequests sums the teams and treats missing as zero', () => {
    expect(totalPendingRequests([{ teams: [{ pendingRequests: 2 }, {}] }, { teams: [{ pendingRequests: 1 }] }, {}])).toBe(3)
    expect(totalPendingRequests(undefined)).toBe(0)
  })
})
