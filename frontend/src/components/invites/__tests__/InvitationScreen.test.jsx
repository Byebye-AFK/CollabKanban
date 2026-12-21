import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const request = vi.fn()
vi.mock('../../../api/client', () => ({ request: (...a) => request(...a) }))

import InvitationScreen from '../InvitationScreen'

const TOKEN = 'abcDEF1234567890_-xyz'
const KEY = 'kanban_pending_invite'
const READY = { outcome: 'READY', boardId: 5, boardName: 'Sprint', teamName: 'Design', role: 'MEMBER', joinsDirectly: true }

function setup(preview, accept) {
  request.mockImplementation(async (path) => {
    if (path === '/invites/preview') return typeof preview === 'function' ? preview() : preview
    if (path === '/invites/accept') return typeof accept === 'function' ? accept() : accept
    throw new Error(`unexpected ${path}`)
  })
  const props = {
    token: TOKEN,
    user: { name: 'Ann', email: 'ann@x.io' },
    onOpenBoard: vi.fn(),
    onWaiting: vi.fn(),
    onDashboard: vi.fn(),
    onUseDifferentAccount: vi.fn(),
  }
  render(<InvitationScreen {...props} />)
  return props
}

beforeEach(() => {
  request.mockReset()
  localStorage.clear()
  sessionStorage.clear()
  sessionStorage.setItem(KEY, JSON.stringify({ token: TOKEN, savedAt: Date.now() }))
})

describe('InvitationScreen preview', () => {
  test('READY shows who invited you to what, as which role, and who you are signed in as', async () => {
    setup(READY)
    expect(await screen.findByRole('heading', { name: "You're invited to Sprint (Design) as Can edit." })).toBeInTheDocument()
    expect(screen.getByText('Signed in as ann@x.io.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Join' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Use a different account' })).toBeInTheDocument()
    expect(request).toHaveBeenCalledWith('/invites/preview', { method: 'POST', body: { token: TOKEN } })
    expect(request).not.toHaveBeenCalledWith('/invites/accept', expect.anything())
    expect(sessionStorage.getItem(KEY)).not.toBeNull()
  })

  test('says an approval is needed when the link does not join directly', async () => {
    setup({ ...READY, joinsDirectly: false })
    expect(await screen.findByText("A Team Leader will need to approve your request.")).toBeInTheDocument()
  })

  test.each([
    ['EXPIRED', 'This link has expired. Ask for a new one.'],
    ['INVALID', 'This link no longer works. Ask for a new one.'],
  ])('%s shows its message and clears the stored token', async (outcome, text) => {
    setup({ outcome })
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Join' })).not.toBeInTheDocument()
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('DECLINED shows the declined message and clears the token', async () => {
    setup({ outcome: 'DECLINED', teamName: 'Design' })
    expect(await screen.findByText('A Team Leader declined your request. You can ask again after a week.')).toBeInTheDocument()
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('ALREADY_MEMBER offers Open board', async () => {
    const props = setup({ outcome: 'ALREADY_MEMBER', boardId: 5, boardName: 'Sprint', teamName: 'Design' })
    expect(await screen.findByText("You're already on Design.")).toBeInTheDocument()
    expect(sessionStorage.getItem(KEY)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Open board' }))
    expect(props.onOpenBoard).toHaveBeenCalledWith(5)
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('PENDING goes straight to the waiting screen using the team id', async () => {
    const props = setup({ outcome: 'PENDING', teamId: 7, teamName: 'Design', boardId: 5 })
    await waitFor(() => expect(props.onWaiting).toHaveBeenCalledWith({ teamId: 7, teamName: 'Design', boardId: 5 }))
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('preview PENDING with a team id does not call accept', async () => {
    const props = setup({ outcome: 'PENDING', teamId: 7, teamName: 'Design', boardId: 5 })
    await waitFor(() => expect(props.onWaiting).toHaveBeenCalled())
    expect(request).not.toHaveBeenCalledWith('/invites/accept', expect.anything())
  })

  test('fallback accept that says JOINED opens the board instead of waiting', async () => {
    const props = setup({ outcome: 'PENDING', teamName: 'Design', boardId: 5 }, { outcome: 'JOINED', boardId: 5, teamId: 7 })
    await waitFor(() => expect(props.onOpenBoard).toHaveBeenCalledWith(5))
    expect(props.onWaiting).not.toHaveBeenCalled()
  })

  test('fallback accept with another outcome shows its message', async () => {
    const props = setup({ outcome: 'PENDING', teamName: 'Design', boardId: 5 }, { outcome: 'DECLINED' })
    expect(await screen.findByText('A Team Leader declined your request. You can ask again after a week.')).toBeInTheDocument()
    expect(props.onWaiting).not.toHaveBeenCalled()
  })

  test('fallback PENDING without a numeric team id never goes to the waiting screen', async () => {
    const props = setup({ outcome: 'PENDING', teamName: 'Design', boardId: 5 }, { outcome: 'PENDING', boardId: 5 })
    expect(await screen.findByText(/could not find your request/i)).toBeInTheDocument()
    expect(props.onWaiting).not.toHaveBeenCalled()
  })

  test('PENDING without a team id asks accept (same request) to learn it', async () => {
    const props = setup({ outcome: 'PENDING', teamName: 'Design', boardId: 5 }, { outcome: 'PENDING', teamId: 7, boardId: 5 })
    await waitFor(() => expect(props.onWaiting).toHaveBeenCalledWith({ teamId: 7, teamName: 'Design', boardId: 5 }))
  })

  test('a failed preview shows the server message and can be retried', async () => {
    let calls = 0
    const props = setup(() => { if (calls++ === 0) throw new Error('Too many attempts. Please wait a few minutes.'); return READY })
    expect(await screen.findByRole('alert')).toHaveTextContent('Too many attempts. Please wait a few minutes.')
    expect(sessionStorage.getItem(KEY)).not.toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('button', { name: 'Join' })).toBeInTheDocument()
    expect(props.onDashboard).not.toHaveBeenCalled()
  })
})

describe('InvitationScreen join', () => {
  test.each(['JOINED', 'ALREADY_MEMBER'])('%s clears the token and opens the board', async (outcome) => {
    const props = setup(READY, { outcome, boardId: 5, teamId: 7 })
    await userEvent.click(await screen.findByRole('button', { name: 'Join' }))
    await waitFor(() => expect(props.onOpenBoard).toHaveBeenCalledWith(5))
    expect(request).toHaveBeenCalledWith('/invites/accept', { method: 'POST', body: { token: TOKEN } })
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('PENDING goes to the waiting screen', async () => {
    const props = setup(READY, { outcome: 'PENDING', boardId: 5, teamId: 7 })
    await userEvent.click(await screen.findByRole('button', { name: 'Join' }))
    await waitFor(() => expect(props.onWaiting).toHaveBeenCalledWith({ teamId: 7, teamName: 'Design', boardId: 5 }))
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test.each([
    ['LIMITED', 'This team has too many pending requests right now. Try again later.'],
    ['DECLINED', 'A Team Leader declined your request. You can ask again after a week.'],
    ['EXPIRED', 'This link has expired. Ask for a new one.'],
    ['INVALID', 'This link no longer works. Ask for a new one.'],
  ])('%s shows a message and Go to dashboard', async (outcome, text) => {
    const props = setup(READY, { outcome })
    await userEvent.click(await screen.findByRole('button', { name: 'Join' }))
    expect(await screen.findByText(text)).toBeInTheDocument()
    expect(sessionStorage.getItem(KEY)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Go to dashboard' }))
    expect(props.onDashboard).toHaveBeenCalled()
  })

  test('the Join button is disabled while the request is in flight (no double accept)', async () => {
    let release
    const props = setup(READY, () => new Promise(r => { release = () => r({ outcome: 'JOINED', boardId: 5 }) }))
    const join = await screen.findByRole('button', { name: 'Join' })
    await userEvent.click(join)
    expect(screen.getByRole('button', { name: 'Join' })).toBeDisabled()
    expect(request.mock.calls.filter(([p]) => p === '/invites/accept')).toHaveLength(1)
    release()
    await waitFor(() => expect(props.onOpenBoard).toHaveBeenCalled())
  })

  test('a network failure on accept shows an error and Join stays available', async () => {
    setup(READY, () => { throw new Error('Network down') })
    await userEvent.click(await screen.findByRole('button', { name: 'Join' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    expect(screen.getByRole('button', { name: 'Join' })).toBeEnabled()
  })

  test('Use a different account keeps the stored token', async () => {
    const props = setup(READY)
    await userEvent.click(await screen.findByRole('button', { name: 'Use a different account' }))
    expect(props.onUseDifferentAccount).toHaveBeenCalled()
    expect(sessionStorage.getItem(KEY)).not.toBeNull()
  })
})

describe('InvitationScreen resilience', () => {
  test.each([
    ['401', Object.assign(new Error('Your session ended'), { status: 401 })],
    ['429', Object.assign(new Error('Too many attempts. Please wait a few minutes.'), { status: 429 })],
    ['network', new Error('Network down')],
  ])('a %s on Join keeps the stored token', async (_n, err) => {
    setup(READY, () => { throw err })
    await userEvent.click(await screen.findByRole('button', { name: 'Join' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(err.message)
    expect(sessionStorage.getItem(KEY)).not.toBeNull()
  })

  test('the token is still stored while accept is in flight', async () => {
    let release
    setup(READY, () => new Promise(r => { release = () => r({ outcome: 'JOINED', boardId: 5 }) }))
    await userEvent.click(await screen.findByRole('button', { name: 'Join' }))
    expect(sessionStorage.getItem(KEY)).not.toBeNull()
    await act(async () => release())
    expect(sessionStorage.getItem(KEY)).toBeNull()
  })

  test('two Join clicks in the same tick send one accept', async () => {
    let release
    setup(READY, () => new Promise(r => { release = () => r({ outcome: 'JOINED', boardId: 5 }) }))
    const join = await screen.findByRole('button', { name: 'Join' })
    act(() => { fireEvent.click(join); fireEvent.click(join) })
    expect(request.mock.calls.filter(([p]) => p === '/invites/accept')).toHaveLength(1)
    await act(async () => release())
  })

  test('StrictMode may preview twice but accepts at most once', async () => {
    request.mockImplementation(async (path) => (path === '/invites/preview'
      ? { outcome: 'PENDING', teamName: 'Design', boardId: 5 }
      : { outcome: 'PENDING', teamId: 7, boardId: 5 }))
    const onWaiting = vi.fn()
    render(
      <React.StrictMode>
        <InvitationScreen token={TOKEN} user={{ email: 'a@x.io' }} onOpenBoard={vi.fn()} onWaiting={onWaiting} onDashboard={vi.fn()} onUseDifferentAccount={vi.fn()} />
      </React.StrictMode>,
    )
    await waitFor(() => expect(onWaiting).toHaveBeenCalled())
    expect(request.mock.calls.filter(([p]) => p === '/invites/accept').length).toBeLessThanOrEqual(1)
  })
})

describe('InvitationScreen accessibility', () => {
  test('every view has a heading and focus moves to it', async () => {
    setup(READY)
    const heading = await screen.findByRole('heading', { level: 1 })
    expect(heading).toHaveFocus()
  })

  test.each([
    [{ outcome: 'EXPIRED' }],
    [{ outcome: 'DECLINED' }],
    [{ outcome: 'ALREADY_MEMBER', teamName: 'Design', boardId: 5 }],
  ])('%o has a heading', async (p) => {
    setup(p)
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument()
  })

  test('the error view has a heading', async () => {
    setup(() => { throw new Error('boom') })
    expect(await screen.findByRole('heading', { name: "We couldn't check this invitation" })).toBeInTheDocument()
  })
})
