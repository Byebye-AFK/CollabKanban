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
  window.history.replaceState({}, '', '/')
  getDashboard.mockReset()
  getCachedWorkspaces.mockReset().mockReturnValue([])
  disconnectSocket.mockReset()
  clearCachedWorkspaces.mockReset()
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

describe('session ended', () => {
  test('a 401 signs out, disconnects the socket and shows the notice', async () => {
    signIn()
    localStorage.setItem('kanban_pending_invite', JSON.stringify({ token: INVITE, savedAt: Date.now() }))
    render(<App />)
    expect(screen.getByText('Dashboard page')).toBeInTheDocument()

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
    expect(localStorage.getItem('kanban_pending_invite')).not.toBeNull()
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
    expect(JSON.parse(localStorage.getItem('kanban_pending_invite')).token).toBe(INVITE)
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
