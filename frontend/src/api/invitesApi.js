// ── Share links and join requests ───────────────────────────
// Every call goes through client.request. An invite token only ever
// travels in a request body, never in a path or query string.

import { request } from './client'

const post = (path, body) => request(path, { method: 'POST', body })

/** POST /invites. The response is the only place the token appears. */
export const createInvite = ({ boardId, role, expiresInDays, maxUses }) =>
  post('/invites', { boardId, role, expiresInDays, maxUses })

/** POST /invites/preview: what accepting would do now. Does not use up the link. */
export const previewInvite = token => post('/invites/preview', { token })

/** POST /invites/accept: joins, or files a request, depending on the link. */
export const acceptInvite = token => post('/invites/accept', { token })

export const listTeamInvites = teamId => request(`/teams/${teamId}/invites`)

export const revokeInvite = inviteId => request(`/invites/${inviteId}`, { method: 'DELETE' })

export const listJoinRequests = teamId => request(`/teams/${teamId}/join-requests`)

export const approveJoinRequest = (requestId, { role, version }) =>
  post(`/join-requests/${requestId}/approve`, { role, version })

export const rejectJoinRequest = (requestId, { version }) =>
  post(`/join-requests/${requestId}/reject`, { version })

export const getJoinStatus = teamId => request(`/join-requests/status?teamId=${encodeURIComponent(teamId)}`)

export const getMyJoinRequests = () => request('/join-requests/mine')

/** The link a person shares. The token sits in the fragment, so it is never sent to a server by the browser. */
export const inviteUrl = token => `${window.location.origin}/invite#${token}`

/** Pending requests across every team of every workspace, for the sidebar badge. */
export function totalPendingRequests(workspaces) {
  return (workspaces ?? []).reduce(
    (sum, ws) => sum + (ws?.teams ?? []).reduce((n, t) => n + (Number(t?.pendingRequests) || 0), 0),
    0,
  )
}

/** "3 pending requests" / "1 pending request", for badges. */
export const pendingLabel = count => `${count} pending request${count === 1 ? '' : 's'}`

export const JOIN_DECLINED_MESSAGE = 'A Team Leader declined your request. You can ask again after a week.'
