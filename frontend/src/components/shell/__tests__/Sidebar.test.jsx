import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Sidebar from '../Sidebar'
import { createBoard } from '../../../api/boardApi'
import { cacheWorkspace, getDashboard } from '../../../api/dashboardApi'
import { addTeamMembers } from '../../../api/teamsApi'

vi.mock('../../../api/boardApi', () => ({ createBoard: vi.fn() }))
vi.mock('../../../api/dashboardApi', async (importOriginal) => ({
  ...(await importOriginal()),
  cacheWorkspace: vi.fn(),
  getDashboard: vi.fn(),
}))
vi.mock('../../../api/teamsApi', async (importOriginal) => ({
  ...(await importOriginal()),
  addTeamMembers: vi.fn(),
}))

const dan = { userId: 12, name: 'Dan Kite', email: 'dan@example.com' }

const workspace = {
  workspaceId: 7,
  name: 'Backend Team',
  isManager: true,
  capabilities: { canCreateBoardWithNewTeam: true },
  people: [dan],
  teams: [{ id: 4, name: 'API', memberCount: 0, members: [], capabilities: { canCreateBoard: true, canManageTeam: true } }],
  boards: [{ boardId: 1, name: 'First Board' }],
}

const createFromSidebar = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'New board in Backend Team' }))
  await userEvent.type(screen.getByLabelText('Board name'), 'Sprint 25')
  await userEvent.selectOptions(screen.getByLabelText('Team'), 'API')
  await userEvent.click(screen.getByRole('checkbox', { name: /Dan Kite/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Create board' }))
}

describe('Sidebar — new board', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    createBoard.mockResolvedValue({ boardId: 9, name: 'Sprint 25', teamId: 4, columns: [] })
  })

  test('creates the board, adds the picked people to its team and opens it', async () => {
    addTeamMembers.mockResolvedValue({ added: [12], failed: [] })
    const onOpenBoard = vi.fn()
    render(<Sidebar workspaces={[workspace]} onOpenBoard={onOpenBoard} />)

    await createFromSidebar()

    expect(createBoard).toHaveBeenCalledWith({ name: 'Sprint 25', teamId: 4, workspaceId: 7, position: 1 })
    await waitFor(() => expect(onOpenBoard).toHaveBeenCalled())
    expect(addTeamMembers).toHaveBeenCalledWith(4, [12])

    const [boardId, opened, boardName] = onOpenBoard.mock.calls[0]
    expect(boardId).toBe(9)
    expect(boardName).toBe('Sprint 25')
    expect(opened.boards.map(b => b.boardId)).toEqual([1, 9])
    expect(opened.teams[0].members).toEqual([dan])
    expect(cacheWorkspace).toHaveBeenCalledWith(opened)
  })

  describe('with New team picked', () => {
    const pickNewTeam = async () => {
      await userEvent.click(screen.getByRole('button', { name: 'New board in Backend Team' }))
      await userEvent.type(screen.getByLabelText('Board name'), 'Solo')
      await userEvent.selectOptions(screen.getByLabelText('Team'), screen.getByRole('option', { name: /New team/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Create board' }))
    }

    test('sends no teamId, reloads the workspace and opens the board with the server-made team', async () => {
      createBoard.mockResolvedValue({ boardId: 10, name: 'Solo', teamId: 55, columns: [] })
      const refreshed = {
        ...workspace,
        teams: [...workspace.teams, { id: 55, name: 'Solo', members: [dan], capabilities: { canManageTeam: true } }],
        boards: [...workspace.boards, { boardId: 10, name: 'Solo', teamId: 55, canEdit: true, canManage: true }],
      }
      getDashboard.mockResolvedValue({ workspaces: [refreshed], stats: {} })
      const onOpenBoard = vi.fn()
      render(<Sidebar workspaces={[workspace]} onOpenBoard={onOpenBoard} />)

      await pickNewTeam()

      expect(createBoard).toHaveBeenCalledWith({ name: 'Solo', teamId: null, workspaceId: 7, position: 1 })
      expect(addTeamMembers).not.toHaveBeenCalled()
      await waitFor(() => expect(onOpenBoard).toHaveBeenCalled())
      expect(getDashboard).toHaveBeenCalledTimes(1)
      const [boardId, opened] = onOpenBoard.mock.calls[0]
      expect(boardId).toBe(10)
      expect(opened).toBe(refreshed)
      expect(opened.teams.map(t => t.id)).toContain(55)
    })

    test('falls back to the local copy when the reload fails', async () => {
      createBoard.mockResolvedValue({ boardId: 10, name: 'Solo', teamId: 55, columns: [] })
      getDashboard.mockRejectedValue(new Error('offline'))
      const onOpenBoard = vi.fn()
      render(<Sidebar workspaces={[workspace]} onOpenBoard={onOpenBoard} />)

      await pickNewTeam()

      await waitFor(() => expect(onOpenBoard).toHaveBeenCalled())
      expect(onOpenBoard.mock.calls[0][1].boards.map(b => b.boardId)).toEqual([1, 10])
    })
  })

  test('disables the + button with its reason when no team and no new team is allowed', async () => {
    const locked = { ...workspace, capabilities: {}, teams: [{ ...workspace.teams[0], capabilities: { canCreateBoard: false } }] }
    render(<Sidebar workspaces={[locked]} />)

    const plus = screen.getByRole('button', { name: 'New board in Backend Team' })
    expect(plus).toHaveAttribute('aria-disabled', 'true')
    expect(plus).toHaveAccessibleDescription('Only Team Leaders and workspace managers can create boards')
    await userEvent.click(plus)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('keeps the dialog open when someone could not be added', async () => {
    addTeamMembers.mockResolvedValue({ added: [], failed: [{ userId: 12, message: 'Nope' }] })
    const onOpenBoard = vi.fn()
    render(<Sidebar workspaces={[workspace]} onOpenBoard={onOpenBoard} />)

    await createFromSidebar()

    expect(await screen.findByRole('alert')).toHaveTextContent('Dan Kite: Nope')
    expect(onOpenBoard).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Open board' }))
    expect(onOpenBoard).toHaveBeenCalledWith(9, expect.anything(), 'Sprint 25')
  })
})

describe('Sidebar pending requests badge', () => {
  const withPending = (...counts) => [{
    ...workspace,
    teams: counts.map((n, i) => ({ id: i + 1, name: `T${i}`, memberCount: 0, members: [], pendingRequests: n })),
  }]

  test('the Teams entry carries the total, announced as pending requests', () => {
    render(<Sidebar workspaces={withPending(2, 1)} />)
    const teams = screen.getByRole('button', { name: 'Teams' })
    expect(teams).toHaveAccessibleDescription('3 pending requests')
    expect(teams).toHaveTextContent('3')
  })

  test('uses the singular for one request', () => {
    render(<Sidebar workspaces={withPending(1)} />)
    expect(screen.getByRole('button', { name: 'Teams' })).toHaveAccessibleDescription('1 pending request')
  })

  test('no badge when nothing is pending', () => {
    render(<Sidebar workspaces={withPending(0)} />)
    const teams = screen.getByRole('button', { name: 'Teams' })
    expect(screen.queryByText(/pending request/)).not.toBeInTheDocument()
    expect(teams).toHaveTextContent(/^Teams$/)
  })
})
