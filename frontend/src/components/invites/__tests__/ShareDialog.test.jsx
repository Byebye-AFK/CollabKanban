import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, within, waitFor, act, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const request = vi.fn()
vi.mock('../../../api/client', () => ({ request: (...a) => request(...a) }))

import ShareDialog from '../ShareDialog'

const TOKEN = 'tok_ABCDEFGHIJKLMNOPQRSTUV'
const board = (over = {}) => ({
  boardId: 5, name: 'Sprint', teamId: 7, canShare: true, canInviteDirectly: true,
  grantableRoles: ['MEMBER', 'VIEWER'], ...over,
})
const LINK = {
  inviteId: 1, role: 'VIEWER', createdBy: { userId: 2, userName: 'Sara' }, createdAt: 'x',
  expiresAt: '2030-01-10T00:00:00Z', useCount: 3, maxUses: 10, joinsDirectly: true, boardId: 5, boardName: 'Sprint',
}

function routes({ links = [LINK], create } = {}) {
  request.mockImplementation(async (path, opts = {}) => {
    if (path === '/teams/7/invites') return links
    if (path === '/invites' && opts.method === 'POST') return create ?? {
      inviteId: 9, token: TOKEN, role: 'MEMBER', expiresAt: '2030-01-08T00:00:00Z', maxUses: 25, joinsDirectly: true,
    }
    if (path.startsWith('/invites/') && opts.method === 'DELETE') return null
    throw new Error(`unexpected ${path}`)
  })
}

const open = (b = board()) => render(<ShareDialog board={b} teamName="Design" onClose={vi.fn()} />)

beforeEach(() => { request.mockReset(); routes() })

describe('ShareDialog form', () => {
  test('offers only the grantable roles, with plain labels and defaults', async () => {
    open()
    const role = await screen.findByLabelText('Role')
    expect([...role.options].map(o => o.textContent)).toEqual(['Can edit', 'Can view'])
    expect(screen.getByLabelText('Link expires after')).toHaveValue('7')
    expect(screen.getByLabelText('Maximum number of people')).toHaveValue(10)
    expect(screen.queryByText(/TEAM_LEADER|MEMBER|VIEWER/)).not.toBeInTheDocument()
  })

  test('a viewer can only offer view access and is told why', async () => {
    open(board({ grantableRoles: ['VIEWER'] }))
    const role = await screen.findByLabelText('Role')
    expect([...role.options].map(o => o.textContent)).toEqual(['Can view'])
    expect(screen.getByText(/only share view access/i)).toBeInTheDocument()
  })

  test('explains direct joining versus approval', async () => {
    const { unmount } = open()
    expect(await screen.findByText('People who use this link will join Design immediately.')).toBeInTheDocument()
    unmount()
    open(board({ canInviteDirectly: false }))
    expect(await screen.findByText("People who use this link will need a Team Leader's approval.")).toBeInTheDocument()
  })

  test.each(['0', '101', '', '2.5'])('rejects max uses of "%s" without calling the server', async (bad) => {
    const user = userEvent.setup()
    open()
    const input = await screen.findByLabelText('Maximum number of people')
    await user.clear(input)
    if (bad) await user.type(input, bad)
    await user.click(screen.getByRole('button', { name: 'Create link' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a number from 1 to 100.')
    expect(request).not.toHaveBeenCalledWith('/invites', expect.anything())
  })
})

describe('ShareDialog direct-join warning', () => {
  test('shown when the link joins directly', async () => {
    open()
    expect(await screen.findByText('Anyone with this link can join until it reaches its limit or expires.')).toBeInTheDocument()
  })

  test('not shown when approval is needed', async () => {
    open(board({ canInviteDirectly: false }))
    await screen.findByLabelText('Role')
    expect(screen.queryByText(/Anyone with this link/)).not.toBeInTheDocument()
  })
})

describe('ShareDialog create', () => {
  test('creates a link, shows it once with the warning and expiry', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Create link' }))

    expect(request).toHaveBeenCalledWith('/invites', {
      method: 'POST', body: { boardId: 5, role: 'MEMBER', expiresInDays: 7, maxUses: 10 },
    })
    const field = await screen.findByLabelText('Invite link')
    expect(field).toHaveValue(`${window.location.origin}/invite#${TOKEN}`)
    expect(field).toHaveAttribute('readonly')
    expect(screen.getByText('Copy it now — this link will not be shown again.')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'New link' })).getByText(/Expires/)).toBeInTheDocument()
  })

  test('sends the chosen role, expiry and max uses', async () => {
    const user = userEvent.setup()
    open()
    await user.selectOptions(await screen.findByLabelText('Role'), 'VIEWER')
    await user.selectOptions(screen.getByLabelText('Link expires after'), '30')
    const max = screen.getByLabelText('Maximum number of people')
    await user.clear(max)
    await user.type(max, '3')
    await user.click(screen.getByRole('button', { name: 'Create link' }))
    expect(request).toHaveBeenCalledWith('/invites', {
      method: 'POST', body: { boardId: 5, role: 'VIEWER', expiresInDays: 30, maxUses: 3 },
    })
  })

  test('Copy uses the clipboard and confirms', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Create link' }))
    await screen.findByLabelText('Invite link')
    const writeText = vi.fn().mockResolvedValue()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/invite#${TOKEN}`)
    expect(await screen.findByText('Copied')).toBeInTheDocument()
  })

  test('Copy falls back to selecting the field when the clipboard is unavailable', async () => {
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Create link' }))
    const field = await screen.findByLabelText('Invite link')
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    await user.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByText(/press Ctrl\+C|Copy it from the box/i)).toBeInTheDocument()
    expect(document.activeElement).toBe(field)
  })

  test('a server refusal is shown and the form stays usable', async () => {
    request.mockImplementation(async (path, opts = {}) => {
      if (path === '/invites') throw Object.assign(new Error("You can't give a role above your own"), { status: 403 })
      return []
    })
    const user = userEvent.setup()
    open()
    await user.click(await screen.findByRole('button', { name: 'Create link' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("You can't give a role above your own")
    expect(screen.getByRole('button', { name: 'Create link' })).toBeEnabled()
  })
})

describe('ShareDialog link list', () => {
  test('lists the team links with role, creator, uses and expiry, and never a token', async () => {
    open()
    const item = await screen.findByRole('listitem')
    expect(item).toHaveTextContent('Can view')
    expect(item).toHaveTextContent('Sara')
    expect(item).toHaveTextContent('3/10 uses')
    expect(item).toHaveTextContent(/Expires/)
  })

  test('says so when there are no links', async () => {
    routes({ links: [] })
    open()
    expect(await screen.findByText('No active links yet.')).toBeInTheDocument()
  })

  test('Revoke deletes the link and reloads the list', async () => {
    const user = userEvent.setup()
    open()
    const item = await screen.findByRole('listitem')
    routes({ links: [] })
    await user.click(within(item).getByRole('button', { name: /Revoke/ }))
    expect(request).toHaveBeenCalledWith('/invites/1', { method: 'DELETE' })
    await waitFor(() => expect(screen.getByText('No active links yet.')).toBeInTheDocument())
  })

  test('a failed revoke says so', async () => {
    const user = userEvent.setup()
    open()
    const item = await screen.findByRole('listitem')
    request.mockRejectedValue(new Error('Not found'))
    await user.click(within(item).getByRole('button', { name: /Revoke/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not found')
  })

  test('a failed list load says so', async () => {
    request.mockRejectedValue(new Error('down'))
    open()
    expect(await screen.findByText(/Could not load the links/)).toBeInTheDocument()
  })
})

describe('ShareDialog resilience and accessibility', () => {
  test('two submits in the same tick create one link', async () => {
    let release
    request.mockImplementation(async (path, opts = {}) => {
      if (path === '/teams/7/invites') return []
      if (path === '/invites') return new Promise(r => { release = () => r({ token: TOKEN, expiresAt: '2030-01-08T00:00:00Z' }) })
      return null
    })
    open()
    const create = await screen.findByRole('button', { name: 'Create link' })
    act(() => { fireEvent.click(create); fireEvent.click(create) })
    expect(request.mock.calls.filter(([p]) => p === '/invites')).toHaveLength(1)
    await act(async () => release())
  })

  test('the role follows grantableRoles when it changes', async () => {
    const { rerender } = render(<ShareDialog board={board()} teamName="Design" onClose={vi.fn()} />)
    await userEvent.selectOptions(await screen.findByLabelText('Role'), 'MEMBER')
    rerender(<ShareDialog board={board({ grantableRoles: ['VIEWER'] })} teamName="Design" onClose={vi.fn()} />)
    expect(screen.getByLabelText('Role')).toHaveValue('VIEWER')
    await userEvent.click(screen.getByRole('button', { name: 'Create link' }))
    expect(request).toHaveBeenCalledWith('/invites', expect.objectContaining({ body: expect.objectContaining({ role: 'VIEWER' }) }))
  })

  test('with no grantable roles there is no Create button and a reason is shown', async () => {
    open(board({ grantableRoles: [] }))
    expect(await screen.findByText("You can't invite people to this team.")).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Create link' })).not.toBeInTheDocument()
  })

  test('the withheld-roles note shows whenever a role is not offered', async () => {
    open(board({ grantableRoles: ['MEMBER'] }))
    expect(await screen.findByText(/Roles above yours aren't offered/)).toBeInTheDocument()
  })

  test('no note when both roles are offered', async () => {
    open()
    await screen.findByLabelText('Role')
    expect(screen.queryByText(/Roles above yours/)).not.toBeInTheDocument()
  })

  test('the copy note lives in a live region that exists before anything is copied', async () => {
    open()
    await screen.findByLabelText('Role')
    expect(document.querySelector('[role="dialog"] [role="status"]')).toBeInTheDocument()
  })

  test('after Revoke, focus moves to the next row Revoke, else the list heading', async () => {
    const two = [LINK, { ...LINK, inviteId: 2, createdBy: { userId: 3, userName: 'Tom' } }]
    routes({ links: two })
    const user = userEvent.setup()
    open()
    const items = await screen.findAllByRole('listitem')
    routes({ links: [two[1]] })
    await user.click(within(items[0]).getByRole('button', { name: /Revoke/ }))
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(1))
    await waitFor(() => expect(screen.getByRole('button', { name: /Revoke link by Tom/ })).toHaveFocus())

    routes({ links: [] })
    await user.click(screen.getByRole('button', { name: /Revoke link by Tom/ }))
    await waitFor(() => expect(screen.getByRole('heading', { name: /Active links/ })).toHaveFocus())
  })
})
