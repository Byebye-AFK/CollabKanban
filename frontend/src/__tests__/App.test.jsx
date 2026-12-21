import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const getDashboard = vi.fn()
const getCachedWorkspaces = vi.fn()
const clearCachedWorkspaces = vi.fn()
const disconnectSocket = vi.fn()

vi.mock('../api/dashboardApi', () => ({
  getDashboard: (...a) => getDashboard(...a),
  getCachedWorkspaces: (...a) => getCachedWorkspaces(...a),
  clearCachedWorkspaces: (...a) => clearCachedWorkspaces(...a),
  rememberVisit: vi.fn(),
}))
const previewInvite = vi.fn()
const acceptInvite = vi.fn()
const getJoinStatus = vi.fn()
vi.mock('../api/invitesApi', async (importOriginal) => ({
  ...(await importOriginal()),
  previewInvite: (...a) => previewInvite(...a),
  acceptInvite: (...a) => acceptInvite(...a),
  getJoinStatus: (...a) => getJoinStatus(...a),
}))
vi.mock('../api/socket', () => ({ disconnectSocket: (...a) => disconnectSocket(...a) }))

// Pages are stubbed: App's job here is wiring, not what the pages render.
vi.mock('../pages/BoardPage', () => ({
  default: ({ boardId, workspace, onBack }) => (
    <div>
      <p>Board {boardId} in {workspace?.name ?? 'no workspace'}</p>
      <button onClick={onBack}>Back</button>
    </div>
  ),
}))
vi.mock('../pages/DashboardPage', () => ({
  default: ({ onOpenBoard, onSignOut }) => (
    <div>
      <p>Dashboard page</p>
      <button onClick={() => onOpenBoard(5, WS)}>Open five</button>
      <button onClick={onSignOut}>Sign out</button>
    </div>
  ),
}))
vi.mock('../pages/LandingPage', () => ({
  default: ({ onLogin }) => <button onClick={onLogin}>Landing sign in</button>,
}))
vi.mock('../components/LoginModal', () => ({
  default: ({ onLogin }) => <button onClick={() => onLogin({ name: 'Ann', email: 'a@x.io' })}>Submit login</button>,
}))
vi.mock('../pages/BoardsPage', () => ({ default: () => null }))
vi.mock('../pages/StarredPage', () => ({ default: () => null }))
vi.mock('../pages/TeamsPage', () => ({ default: () => null }))

import App from '../App'
import { request } from '../api/client'

const WS = { workspaceId: 1, name: 'Product Core', boards: [{ boardId: 5, name: 'Sprint' }] }
const INVITE = 'abcDEF1234567890_-xyz'

function signIn() {
  localStorage.setItem('jwt_token', 'tok')
  localStorage.setItem('kanban_user', JSON.stringify({ name: 'Ann', email: 'a@x.io' }))
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  window.history.replaceState({}, '', '/')
  getDashboard.mockReset().mockResolvedValue({ workspaces: [] })
  previewInvite.mockReset()
  acceptInvite.mockReset()
  getJoinStatus.mockReset().mockResolvedValue({ status: 'PENDING' })
  getCachedWorkspaces.mockReset().mockReturnValue([])
  disconnectSocket.mockReset()
  clearCachedWorkspaces.mockReset()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('session ended', () => {
  test('a 401 signs out, disconnects the socket and shows the notice', async () => {
    signIn()
    render(<App />)
    expect(screen.getByText('Dashboard page')).toBeInTheDocument()
    sessionStorage.setItem('kanban_pending_invite', JSON.stringify({ token: INVITE, savedAt: Date.now() }))

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: false, status: 401, text: async () => '{"message":"expired"}',
    }))
    await act(async () => { await request('/workspace/mine').catch(() => {}) })

    expect(screen.getByRole('alert')).toHaveTextContent('Your session ended. Please sign in again.')
    expect(screen.getByText('Landing sign in')).toBeInTheDocument()
    expect(screen.queryByText('Dashboard page')).not.toBeInTheDocument()
    expect(localStorage.getItem('jwt_token')).toBeNull()
    expect(localStorage.getItem('kanban_user')).toBeNull()
    // A pending invite must survive so it can be used after signing back in.
    expect(sessionStorage.getItem('kanban_pending_invite')).not.toBeNull()
    expect(disconnectSocket).toHaveBeenCalled()
    expect(clearCachedWorkspaces).toHaveBeenCalled()
  })

  test('the notice can be dismissed', async () => {
    signIn()
    const user = userEvent.setup()
    render(<App />)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' }))
    await act(async () => { await request('/x').catch(() => {}) })

    await user.click(screen.getByRole('button', { name: 'Dismiss notice' }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('closes an open board and resets the URL', async () => {
    signIn()
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByText('Open five'))
    expect(window.location.pathname).toBe('/board/5')

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' }))
    await act(async () => { await request('/x').catch(() => {}) })

    expect(screen.queryByText(/Board 5/)).not.toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
    expect(screen.getByRole('alert')).toHaveTextContent('Your session ended')
  })

  test('the notice goes away after signing in again', async () => {
    signIn()
    const user = userEvent.setup()
    render(<App />)
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' }))
    await act(async () => { await request('/x').catch(() => {}) })

    await user.click(screen.getByText('Landing sign in'))
    await user.click(screen.getByText('Submit login'))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('Dashboard page')).toBeInTheDocument()
  })
})

describe('startup URL intents', () => {
  test('an invite link is stored and removed from the address bar', () => {
    window.history.replaceState({}, '', `/invite#${INVITE}`)
    render(<App />)
    expect(window.location.pathname).toBe('/')
    expect(window.location.hash).toBe('')
    expect(JSON.parse(sessionStorage.getItem('kanban_pending_invite')).token).toBe(INVITE)
  })

  test('/board/5 opens the board from the cached workspaces', async () => {
    signIn()
    getCachedWorkspaces.mockReturnValue([WS])
    window.history.replaceState({}, '', '/board/5')
    render(<App />)
    expect(await screen.findByText('Board 5 in Product Core')).toBeInTheDocument()
    expect(getDashboard).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/board/5')
  })

  test('/board/5 loads the dashboard when nothing is cached', async () => {
    signIn()
    getDashboard.mockResolvedValue({ workspaces: [WS] })
    window.history.replaceState({}, '', '/board/5')
    render(<App />)
    expect(await screen.findByText('Board 5 in Product Core')).toBeInTheDocument()
    expect(getDashboard).toHaveBeenCalledTimes(1)
  })

  test('an unknown board falls back to the dashboard with a message', async () => {
    signIn()
    getDashboard.mockResolvedValue({ workspaces: [WS] })
    window.history.replaceState({}, '', '/board/99')
    render(<App />)
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(/could not be found/i)
    expect(window.location.pathname).toBe('/')
  })

  test('a failed load says so instead of claiming the board is missing', async () => {
    signIn()
    getDashboard.mockRejectedValue(new Error('down'))
    window.history.replaceState({}, '', '/board/5')
    render(<App />)
    expect(await screen.findByRole('status')).toHaveTextContent('Could not load that board. Please try again.')
    expect(screen.queryByText(/could not be found/i)).not.toBeInTheDocument()
  })

  test('a failed dashboard load also falls back to the dashboard', async () => {
    signIn()
    getDashboard.mockRejectedValue(new Error('down'))
    window.history.replaceState({}, '', '/board/5')
    render(<App />)
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })

  test('a deep link survives a full-page Google sign-in', async () => {
    getCachedWorkspaces.mockReturnValue([WS])
    window.history.replaceState({}, '', '/board/5')
    const first = render(<App />)
    expect(sessionStorage.getItem('kanban_pending_board')).toBe('5')
    first.unmount()

    // The OAuth redirect lands back on the callback with a token.
    const payload = btoa(JSON.stringify({ sub: 'ann@x.io' }))
    window.history.replaceState({}, '', `/oauth2/callback#token=h.${payload}.s`)
    render(<App />)

    expect(await screen.findByText('Board 5 in Product Core')).toBeInTheDocument()
    expect(sessionStorage.getItem('kanban_pending_board')).toBeNull()
  })

  test('a board link opened while signed out opens after sign-in', async () => {
    getCachedWorkspaces.mockReturnValue([WS])
    window.history.replaceState({}, '', '/board/5')
    const user = userEvent.setup()
    render(<App />)
    expect(screen.getByText('Landing sign in')).toBeInTheDocument()
    await user.click(screen.getByText('Landing sign in'))
    await user.click(screen.getByText('Submit login'))
    expect(await screen.findByText('Board 5 in Product Core')).toBeInTheDocument()
  })
})

describe('board history', () => {
  test('opening pushes /board/<id> and leaving pushes /', async () => {
    signIn()
    const user = userEvent.setup()
    render(<App />)
    const before = window.history.length

    await user.click(screen.getByText('Open five'))
    expect(window.location.pathname).toBe('/board/5')
    expect(window.history.length).toBe(before + 1)

    await user.click(screen.getByText('Back'))
    expect(window.location.pathname).toBe('/')
    expect(screen.getByText('Dashboard page')).toBeInTheDocument()
  })

  test('browser back and forward close and reopen the board', async () => {
    signIn()
    getCachedWorkspaces.mockReturnValue([WS])
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByText('Open five'))

    window.history.back()
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument()

    window.history.forward()
    expect(await screen.findByText('Board 5 in Product Core')).toBeInTheDocument()
  })

  test('signing out from a board leaves the board URL', async () => {
    signIn()
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByText('Sign out'))
    expect(screen.getByText('Landing sign in')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
    expect(clearCachedWorkspaces).toHaveBeenCalled()
  })
})

const KEY = 'kanban_pending_invite'
const park = () => sessionStorage.setItem(KEY, JSON.stringify({ token: INVITE, savedAt: Date.now() }))
const READY = { outcome: 'READY', boardId: 5, boardName: 'Sprint', teamName: 'Design', role: 'MEMBER', joinsDirectly: true }

describe('invite flow', () => {
  test('the sign-in screen shows a banner while an invite is pending', () => {
    window.history.replaceState({}, '', `/invite#${INVITE}`)
    render(<App />)
    expect(screen.getByText('Sign in to accept your invitation')).toBeInTheDocument()
  })

  test('no banner without an invite', () => {
    render(<App />)
    expect(screen.queryByText('Sign in to accept your invitation')).not.toBeInTheDocument()
  })

  test('email login shows the invitation, Join accepts and opens the board', async () => {
    park()
    previewInvite.mockResolvedValue(READY)
    acceptInvite.mockResolvedValue({ outcome: 'JOINED', boardId: 5, teamId: 7 })
    getDashboard.mockResolvedValue({ workspaces: [WS] })
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByText('Landing sign in'))
    await user.click(screen.getByText('Submit login'))

    expect(await screen.findByText("You're invited to Sprint (Design) as Can edit.")).toBeInTheDocument()
    expect(screen.getByText('Signed in as a@x.io.')).toBeInTheDocument()
    expect(acceptInvite).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Join' }))
    expect(await screen.findByText('Board 5 in Product Core')).toBeInTheDocument()
    expect(acceptInvite).toHaveBeenCalledWith(INVITE)
    expect(getDashboard).toHaveBeenCalled()
    expect(sessionStorage.getItem(KEY)).toBeNull()
    expect(window.location.pathname).toBe('/board/5')
  })

  test('the invite wins over a parked board link', async () => {
    park()
    sessionStorage.setItem('kanban_pending_board', '5')
    previewInvite.mockResolvedValue(READY)
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByText('Landing sign in'))
    await user.click(screen.getByText('Submit login'))
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument()
    expect(screen.queryByText(/Board 5/)).not.toBeInTheDocument()
  })

  test('after a Google callback the invitation shows', async () => {
    park()
    previewInvite.mockResolvedValue(READY)
    const payload = btoa(JSON.stringify({ sub: 'ann@x.io' }))
    window.history.replaceState({}, '', `/oauth2/callback#token=h.${payload}.s`)
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument()
    expect(screen.getByText('Signed in as ann@x.io.')).toBeInTheDocument()
  })

  test('an already signed-in visitor opening an invite link sees the invitation', async () => {
    signIn()
    previewInvite.mockResolvedValue(READY)
    window.history.replaceState({}, '', `/invite#${INVITE}`)
    render(<App />)
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument()
  })

  test('a pending outcome goes to the waiting screen, whose Go to dashboard leaves it', async () => {
    park(); signIn()
    previewInvite.mockResolvedValue(READY)
    acceptInvite.mockResolvedValue({ outcome: 'PENDING', boardId: 5, teamId: 7 })
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Join' }))
    expect(await screen.findByText('Waiting for a Team Leader of Design to approve your request.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go to dashboard' }))
    expect(screen.getByText('Dashboard page')).toBeInTheDocument()
  })

  test('an invalid link clears the token', async () => {
    park(); signIn()
    previewInvite.mockResolvedValue({ outcome: 'INVALID' })
    render(<App />)
    expect(await screen.findByText('This link no longer works. Ask for a new one.')).toBeInTheDocument()
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('Use a different account signs out, keeps the token and shows the banner', async () => {
    park(); signIn()
    previewInvite.mockResolvedValue(READY)
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Use a different account' }))
    expect(screen.getByText('Landing sign in')).toBeInTheDocument()
    expect(screen.getByText('Sign in to accept your invitation')).toBeInTheDocument()
    expect(sessionStorage.getItem(KEY)).not.toBeNull()
    expect(localStorage.getItem('jwt_token')).toBeNull()
    expect(disconnectSocket).toHaveBeenCalled()
  })

  test('a session ending mid-invite keeps the token and the invitation returns after sign-in', async () => {
    park(); signIn()
    previewInvite.mockResolvedValue(READY)
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('button', { name: 'Join' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' }))
    await act(async () => { await request('/x').catch(() => {}) })
    expect(sessionStorage.getItem(KEY)).not.toBeNull()
    expect(screen.getByText('Sign in to accept your invitation')).toBeInTheDocument()
    await user.click(screen.getByText('Landing sign in'))
    await user.click(screen.getByText('Submit login'))
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument()
  })

  test('manual sign-out clears the token', async () => {
    signIn()
    const user = userEvent.setup()
    render(<App />)
    park()
    await user.click(screen.getByText('Sign out'))
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('while the board loads the invite screen says so instead of flashing the old view', async () => {
    park(); signIn()
    previewInvite.mockResolvedValue(READY)
    acceptInvite.mockResolvedValue({ outcome: 'JOINED', boardId: 5, teamId: 7 })
    let release
    getDashboard.mockImplementation(() => new Promise(r => { release = () => r({ workspaces: [WS] }) }))
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Join' }))
    expect(await screen.findByRole('heading', { name: 'Opening board…' })).toBeInTheDocument()
    expect(screen.queryByText('Dashboard page')).not.toBeInTheDocument()
    await act(async () => release())
    expect(await screen.findByText('Board 5 in Product Core')).toBeInTheDocument()
  })

  test('a sign-out while the dashboard loads means the board never opens', async () => {
    park(); signIn()
    previewInvite.mockResolvedValue(READY)
    acceptInvite.mockResolvedValue({ outcome: 'JOINED', boardId: 5, teamId: 7 })
    let release
    getDashboard.mockImplementation(() => new Promise(r => { release = () => r({ workspaces: [WS] }) }))
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Join' }))
    await screen.findByRole('heading', { name: 'Opening board…' })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401, text: async () => '' }))
    await act(async () => { await request('/x').catch(() => {}) })
    await act(async () => release())
    expect(screen.queryByText(/Board 5/)).not.toBeInTheDocument()
    expect(screen.getByText('Landing sign in')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
  })
})
