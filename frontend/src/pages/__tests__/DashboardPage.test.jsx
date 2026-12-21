import React from 'react'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const getDashboard = vi.fn()

vi.mock('../../api/dashboardApi', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getDashboard: (...a) => getDashboard(...a) }
})

// jsdom has no canvas 2D context, and the graph is irrelevant to the header.
vi.mock('../../components/dashboard/GraphView', () => ({ default: () => null }))

import DashboardPage from '../DashboardPage'

beforeEach(() => {
  getDashboard.mockReset().mockResolvedValue({
    workspaces: [],
    stats: { workspaces: 0, boards: 0, teams: 0, members: 0, openCards: 0, done: 0, recent: [] },
  })
})

describe('DashboardPage header', () => {
  test('offers no placeholder invite link or copy button', async () => {
    render(<DashboardPage user={{ name: 'Ann Lee', email: 'ann@example.com' }} onNavigate={() => {}} />)
    await screen.findByText(/Ann/)

    expect(screen.queryByRole('button', { name: /invite/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/copy invite link/i)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/-wk21|\/invite\//)
  })
})

describe('DashboardPage workspace access', () => {
  const ws = (over) => ({
    workspaceId: 1, name: 'Product Core', isManager: false, isOwner: false, capabilities: {},
    members: ['Sara Nolan'], people: [], managers: [], teams: [], boards: [], ...over,
  })

  const open = async (workspace) => {
    getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
    render(<DashboardPage user={{ name: 'Ann', email: 'ann@example.com' }} onNavigate={() => {}} />)
    await userEvent.click(await screen.findByRole('row', { name: /Product Core/ }))
    return screen.findByRole('dialog', { name: 'Product Core' })
  }

  test('the kicker says the caller is a manager, from isManager', async () => {
    const dialog = await open(ws({ isManager: true }))

    expect(dialog).toHaveTextContent('your access: manager')
    expect(dialog).not.toHaveTextContent(/undefined|OWNER|ADMIN/)
  })

  test('the workspace list shows access as a label in the Your access column', async () => {
    getDashboard.mockResolvedValue({ workspaces: [ws({ isManager: true })], stats: {} })
    render(<DashboardPage user={{ name: 'Ann', email: 'ann@example.com' }} onNavigate={() => {}} />)

    const row = await screen.findByRole('row', { name: /Product Core/ })
    expect(within(row).getByText('Manager')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Your access' })).toBeInTheDocument()
  })

  test('otherwise the kicker lists the caller\'s team roles as labels', async () => {
    const dialog = await open(ws({
      teams: [{ id: 1, name: 'A', myRole: 'MEMBER', members: [] }, { id: 2, name: 'B', myRole: 'VIEWER', members: [] }],
    }))

    expect(dialog).toHaveTextContent('your access: can edit, can view')
    expect(dialog).not.toHaveTextContent(/MEMBER|VIEWER/)
  })

  test('Delete workspace needs capabilities.canDeleteWorkspace', async () => {
    const without = await open(ws({ isManager: true }))
    expect(within(without).queryByRole('button', { name: 'Delete workspace' })).not.toBeInTheDocument()
  })

  test('Delete workspace shows when the server allows it', async () => {
    const dialog = await open(ws({ isManager: true, isOwner: true, capabilities: { canDeleteWorkspace: true } }))

    expect(within(dialog).getByRole('button', { name: 'Delete workspace' })).toBeInTheDocument()
  })
})

describe('DashboardPage your requests', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('shows pending requests from the server', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => [{ requestId: 1, teamId: 7, teamName: 'Design', boardName: 'Sprint', status: 'PENDING' }],
    })))
    render(<DashboardPage user={{ name: 'Ann', email: 'ann@example.com' }} onNavigate={() => {}} />)
    expect(await screen.findByText('Waiting for approval to join Design')).toBeInTheDocument()
  })

  test('is hidden when there are none', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [] })))
    render(<DashboardPage user={{ name: 'Ann', email: 'ann@example.com' }} onNavigate={() => {}} />)
    await screen.findByText(/Ann/)
    expect(screen.queryByText('Your requests')).not.toBeInTheDocument()
  })
})
