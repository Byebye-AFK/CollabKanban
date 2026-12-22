import React from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const getDashboard = vi.fn()
const createBoard = vi.fn()
const createTeam = vi.fn()
vi.mock('../../api/dashboardApi', async (orig) => ({ ...(await orig()), getDashboard: (...a) => getDashboard(...a) }))
vi.mock('../../api/boardApi', async (orig) => ({ ...(await orig()), createBoard: (...a) => createBoard(...a) }))
vi.mock('../../api/teamsApi', async (orig) => ({ ...(await orig()), createTeam: (...a) => createTeam(...a) }))
vi.mock('../../components/dashboard/GraphView', () => ({ default: () => null }))

import DashboardPage from '../DashboardPage'
import { setGuideSeen } from '../../api/guideApi'

const ann = { name: 'Ann', email: 'ann@x.io' }
const ws = (id, name, over = {}) => ({
  workspaceId: id, name, isManager: true, members: [], people: [], managers: [],
  capabilities: { canCreateTeam: true, canCreateBoardWithNewTeam: true },
  teams: [{ id: id * 10, name: `${name} team`, memberCount: 2, members: [], capabilities: { canCreateBoard: true } }],
  boards: [{ boardId: id * 100, name: `${name} board`, teamId: id * 10 }], ...over,
})
const show = (workspaces, props = {}) => {
  getDashboard.mockResolvedValue({ workspaces, stats: {} })
  return render(<DashboardPage user={ann} {...props} />)
}

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  setGuideSeen(ann, 'home')
})

describe('recent panels', () => {
  test('open a board and a team', async () => {
    const onOpenBoard = vi.fn()
    const onOpenTeam = vi.fn()
    show([ws(1, 'Core')], { onOpenBoard, onOpenTeam })
    const boards = await screen.findByRole('region', { name: 'Recent boards' })
    await userEvent.click(within(boards).getByRole('button', { name: /Core board/ }))
    expect(onOpenBoard).toHaveBeenCalledWith(100, expect.objectContaining({ workspaceId: 1 }))
    await userEvent.click(within(screen.getByRole('region', { name: 'Recent teams' })).getByRole('button', { name: /Core team/ }))
    expect(onOpenTeam).toHaveBeenCalledWith(expect.objectContaining({ id: 10, workspaceId: 1 }))
  })

  test('New board creates in the workspace that was picked', async () => {
    createBoard.mockResolvedValue({ boardId: 9, name: 'Sprint', teamId: 20 })
    const onOpenBoard = vi.fn()
    show([ws(1, 'Core'), ws(2, 'Sales')], { onOpenBoard })
    await userEvent.click(await screen.findByRole('button', { name: 'New board' }))
    await userEvent.type(screen.getByLabelText('Board name'), 'Sprint')
    await userEvent.selectOptions(screen.getByLabelText('Team'), 'Core team')
    await userEvent.selectOptions(screen.getByLabelText('Workspace'), 'Sales')
    // The other workspace's team no longer applies.
    expect(screen.getByRole('button', { name: 'Create board' })).toBeDisabled()
    await userEvent.selectOptions(screen.getByLabelText('Team'), 'Sales team')
    await userEvent.click(screen.getByRole('button', { name: 'Create board' }))
    expect(createBoard).toHaveBeenCalledWith({ name: 'Sprint', teamId: 20, workspaceId: 2, position: 1 })
    await waitFor(() => expect(onOpenBoard).toHaveBeenCalledWith(9, expect.objectContaining({ workspaceId: 2 }), 'Sprint'))
  })

  test('New team saves and refreshes; a failed refresh still reports the team', async () => {
    createTeam.mockResolvedValue({ teamId: 5 })
    show([ws(1, 'Core')])
    await userEvent.click(await screen.findByRole('button', { name: 'New team' }))
    getDashboard.mockRejectedValue(new Error('offline'))
    await userEvent.type(screen.getByLabelText('Team name'), 'Design')
    await userEvent.click(screen.getByRole('button', { name: 'Create team' }))
    expect(await screen.findByText('Created Design. Reload to see it.')).toBeInTheDocument()
    expect(createTeam).toHaveBeenCalledWith({ name: 'Design', workspaceId: 1 })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('the buttons say why they are disabled', async () => {
    const { unmount } = show([])
    expect(await screen.findByRole('button', { name: 'New board' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'New team' })).toHaveAccessibleDescription('Create a workspace first')
    unmount()
    show([ws(1, 'Core', { capabilities: {}, teams: [] })])
    expect(await screen.findByRole('button', { name: 'New team' })).toHaveAccessibleDescription('Only workspace managers can create teams')
  })
})

describe('first-time guide', () => {
  test('a new user gets it once, and it ends in creating a workspace', async () => {
    const cat = { name: 'Cat', email: 'cat@x.io' }
    const { unmount } = show([], { user: cat })
    expect(await screen.findByRole('dialog', { name: 'Start with a workspace' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create a workspace' }))
    expect(screen.getByRole('dialog', { name: 'Create a workspace' })).toBeInTheDocument()
    unmount()
    show([], { user: cat })
    await screen.findByRole('button', { name: 'New board' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('How it works replays it, from here or from another page', async () => {
    const onSectionShown = vi.fn()
    const { container, unmount } = show([ws(1, 'Core')])
    await screen.findByRole('button', { name: 'New board' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(within(container).getByRole('button', { name: 'How it works', hidden: true }))
    expect(screen.getByRole('dialog', { name: 'Start with a workspace' })).toBeInTheDocument()
    unmount()
    show([ws(1, 'Core')], { initialSection: 'guide', onSectionShown })
    expect(await screen.findByRole('dialog', { name: 'Start with a workspace' })).toBeInTheDocument()
    expect(onSectionShown).toHaveBeenCalled()
  })
})
