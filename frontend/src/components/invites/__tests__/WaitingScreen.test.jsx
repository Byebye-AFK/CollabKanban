import React from 'react'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const request = vi.fn()
vi.mock('../../../api/client', () => ({ request: (...a) => request(...a) }))

import WaitingScreen from '../WaitingScreen'

const setHidden = (hidden) => {
  Object.defineProperty(document, 'hidden', { value: hidden, configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
}
const statusCalls = () => request.mock.calls.filter(([p]) => p === '/join-requests/status?teamId=7').length
const tick = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })

function setup() {
  const props = { teamId: 7, teamName: 'Design', boardId: 5, onJoined: vi.fn(), onDashboard: vi.fn() }
  const view = render(<WaitingScreen {...props} />)
  return { props, ...view }
}

beforeEach(() => {
  vi.useFakeTimers()
  request.mockReset().mockResolvedValue({ status: 'PENDING' })
  Object.defineProperty(document, 'hidden', { value: false, configurable: true })
})
afterEach(() => vi.useRealTimers())

describe('WaitingScreen', () => {
  test('shows the waiting message and Go to dashboard', async () => {
    const { props } = setup()
    expect(screen.getByText('Waiting for a Team Leader of Design to approve your request.')).toBeInTheDocument()
    screen.getByRole('button', { name: 'Go to dashboard' }).click()
    expect(props.onDashboard).toHaveBeenCalled()
  })

  test('checks at once on mount, then every 30 seconds while visible', async () => {
    setup()
    await tick(0)
    expect(statusCalls()).toBe(1)
    await tick(30000)
    expect(statusCalls()).toBe(2)
    await tick(60000)
    expect(statusCalls()).toBe(4)
  })

  test('pauses while the tab is hidden and checks again when it returns', async () => {
    setup()
    await tick(0)
    act(() => setHidden(true))
    await tick(120000)
    expect(statusCalls()).toBe(1)
    await act(async () => { setHidden(false) })
    expect(statusCalls()).toBe(2)
    await tick(30000)
    expect(statusCalls()).toBe(3)
  })

  test('does not check at all when it mounts hidden', async () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    setup()
    await tick(60000)
    expect(statusCalls()).toBe(0)
  })

  test('stops polling on unmount', async () => {
    const { unmount } = setup()
    await tick(0)
    unmount()
    await tick(120000)
    expect(statusCalls()).toBe(1)
  })

  test('JOINED opens the board', async () => {
    request.mockResolvedValue({ status: 'JOINED' })
    const { props } = setup()
    await tick(0)
    expect(props.onJoined).toHaveBeenCalledWith(5)
  })

  test('DECLINED shows the declined message and stops polling', async () => {
    request.mockResolvedValue({ status: 'DECLINED' })
    setup()
    await tick(0)
    expect(screen.getByText('A Team Leader declined your request. You can ask again after a week.')).toBeInTheDocument()
    await tick(90000)
    expect(statusCalls()).toBe(1)
  })

  test('NONE says the request expired', async () => {
    request.mockResolvedValue({ status: 'NONE' })
    setup()
    await tick(0)
    expect(screen.getByText('Your request expired.')).toBeInTheDocument()
  })

  test('a failed poll keeps waiting and tries again, with a notice after three failures', async () => {
    request.mockImplementation(async () => { throw new Error('down') })
    setup()
    await tick(0)
    expect(screen.queryByText(/Couldn't check just now/)).not.toBeInTheDocument()
    await tick(60000)
    expect(statusCalls()).toBe(3)
    expect(screen.getByText("Couldn't check just now. We'll keep trying.")).toBeInTheDocument()
    expect(screen.getByText(/Waiting for a Team Leader/)).toBeInTheDocument()
    request.mockResolvedValue({ status: 'PENDING' })
    await tick(30000)
    expect(screen.queryByText(/Couldn't check just now/)).not.toBeInTheDocument()
  })

  test.each([400, 403])('a %i stops polling with a message', async (status) => {
    request.mockImplementation(async () => { throw Object.assign(new Error('no'), { status }) })
    setup()
    await tick(0)
    expect(screen.getByText(/can no longer check this request/)).toBeInTheDocument()
    await tick(120000)
    expect(statusCalls()).toBe(1)
  })

  test.each([undefined, null, 'abc', 0])('refuses to poll with team id %s', async (teamId) => {
    render(<WaitingScreen teamId={teamId} teamName="Design" boardId={5} onJoined={vi.fn()} onDashboard={vi.fn()} />)
    await tick(120000)
    expect(request).not.toHaveBeenCalled()
    expect(screen.getByRole('heading', { name: 'Something went wrong' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to dashboard' })).toBeInTheDocument()
  })
})
