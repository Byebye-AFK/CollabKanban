import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const request = vi.fn()
vi.mock('../../../api/client', () => ({ request: (...a) => request(...a) }))

import RequestsInbox from '../RequestsInbox'

const req = (over = {}) => ({
  requestId: 3, user: { userId: 9, userName: 'Bob', userEmail: 'bob@x.io' }, requestedRole: 'VIEWER',
  invitedBy: { userId: 2, userName: 'Sara' }, boardId: 5, boardName: 'Sprint', createdAt: 'x', expiresAt: 'y', version: 4, ...over,
})
const teams = [{ id: 7, name: 'Design', pendingRequests: 1 }]

function setup(list = [req()], decide) {
  request.mockImplementation(async (path, opts = {}) => {
    if (path === '/teams/7/join-requests') return typeof list === 'function' ? list() : list
    if (path.startsWith('/join-requests/') && opts.method === 'POST') return decide ? decide(path, opts) : null
    throw new Error(`unexpected ${path}`)
  })
  const props = { teams, onClose: vi.fn(), onChanged: vi.fn() }
  render(<RequestsInbox {...props} />)
  return props
}

beforeEach(() => { request.mockReset() })

describe('RequestsInbox', () => {
  test('lists each request with person, email, role and who invited them', async () => {
    setup()
    const item = await screen.findByRole('listitem')
    expect(item).toHaveTextContent('Bob')
    expect(item).toHaveTextContent('bob@x.io')
    expect(item).toHaveTextContent('Invited by Sara')
    expect(within(item).getByLabelText('Role for Bob')).toHaveValue('VIEWER')
    expect(item).not.toHaveTextContent(/VIEWER|MEMBER/)
  })

  test('Approve sends the default requested role and version, then refreshes', async () => {
    const user = userEvent.setup()
    const props = setup()
    await user.click(await screen.findByRole('button', { name: 'Approve Bob' }))
    expect(request).toHaveBeenCalledWith('/join-requests/3/approve', { method: 'POST', body: { role: 'VIEWER', version: 4 } })
    await waitFor(() => expect(props.onChanged).toHaveBeenCalled())
  })

  test('Approve uses the role the leader picked', async () => {
    const user = userEvent.setup()
    setup()
    await user.selectOptions(await screen.findByLabelText('Role for Bob'), 'MEMBER')
    await user.click(screen.getByRole('button', { name: 'Approve Bob' }))
    expect(request).toHaveBeenCalledWith('/join-requests/3/approve', { method: 'POST', body: { role: 'MEMBER', version: 4 } })
  })

  test('Decline sends the version and removes the row', async () => {
    const user = userEvent.setup()
    let decided = false
    const props = setup(() => (decided ? [] : [req()]), () => { decided = true; return null })
    await user.click(await screen.findByRole('button', { name: 'Decline Bob' }))
    expect(request).toHaveBeenCalledWith('/join-requests/3/reject', { method: 'POST', body: { version: 4 } })
    await waitFor(() => expect(screen.queryByRole('listitem')).not.toBeInTheDocument())
    expect(props.onChanged).toHaveBeenCalled()
  })

  test('409 says someone else decided, reloads the list and refreshes', async () => {
    const user = userEvent.setup()
    let n = 0
    const props = setup(() => (n++ === 0 ? [req()] : []), () => {
      throw Object.assign(new Error('Conflict'), { status: 409 })
    })
    await user.click(await screen.findByRole('button', { name: 'Approve Bob' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone else already decided this request')
    await waitFor(() => expect(screen.queryByRole('listitem')).not.toBeInTheDocument())
    expect(props.onChanged).toHaveBeenCalled()
  })

  test('another failure shows its message and keeps the row', async () => {
    const user = userEvent.setup()
    setup([req()], () => { throw Object.assign(new Error('Server down'), { status: 500 }) })
    await user.click(await screen.findByRole('button', { name: 'Decline Bob' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Server down')
    expect(screen.getByRole('listitem')).toBeInTheDocument()
  })

  test('empty list says there is nothing to review', async () => {
    setup([])
    expect(await screen.findByText('No requests waiting.')).toBeInTheDocument()
  })

  test('a failed load says so', async () => {
    request.mockImplementation(async () => { throw new Error('down') })
    render(<RequestsInbox teams={teams} onClose={vi.fn()} onChanged={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the requests.')
  })

  test('groups by team when given several', async () => {
    request.mockImplementation(async (path) => (path === '/teams/7/join-requests' ? [req()] : [req({ requestId: 4, user: { userId: 8, userName: 'Cy', userEmail: 'c@x.io' } })]))
    render(<RequestsInbox teams={[...teams, { id: 8, name: 'Ops', pendingRequests: 1 }]} onClose={vi.fn()} onChanged={vi.fn()} />)
    expect(await screen.findByRole('heading', { name: 'Design' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Ops' })).toBeInTheDocument()
  })

  test('404 says the request is no longer pending, reloads and refreshes', async () => {
    const user = userEvent.setup()
    let n = 0
    const props = setup(() => (n++ === 0 ? [req()] : []), () => {
      throw Object.assign(new Error('Not found'), { status: 404 })
    })
    await user.click(await screen.findByRole('button', { name: 'Decline Bob' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('That request is no longer pending.')
    await waitFor(() => expect(screen.queryByRole('listitem')).not.toBeInTheDocument())
    expect(props.onChanged).toHaveBeenCalled()
  })

  test('two Approve clicks in the same tick send one request', async () => {
    let release
    setup([req()], () => new Promise(r => { release = () => r(null) }))
    const approve = await screen.findByRole('button', { name: 'Approve Bob' })
    act(() => { fireEvent.click(approve); fireEvent.click(approve) })
    expect(request.mock.calls.filter(([p]) => p === '/join-requests/3/approve')).toHaveLength(1)
    await act(async () => release())
  })
})
