import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

const getDashboard = vi.fn()
const addTeamMembers = vi.fn()
const createTeam = vi.fn()
const changeMemberRole = vi.fn()
const removeTeamMember = vi.fn()
const deleteTeam = vi.fn()

vi.mock('../../api/dashboardApi', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getDashboard: (...a) => getDashboard(...a) }
})

vi.mock('../../api/teamsApi', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    addTeamMembers: (...a) => addTeamMembers(...a),
    createTeam: (...a) => createTeam(...a),
    changeMemberRole: (...a) => changeMemberRole(...a),
    removeTeamMember: (...a) => removeTeamMember(...a),
    deleteTeam: (...a) => deleteTeam(...a),
  }
})

import TeamsPage from '../TeamsPage'

const workspace = {
  workspaceId: 1,
  name: 'Product Core',
  isManager: true,
  capabilities: { canCreateTeam: true },
  members: ['Sara Nolan'],
  teams: [
    { id: 't1', name: 'Design', memberCount: 4, myRole: null, capabilities: { canManageTeam: true, canDelete: true }, members: [] },
    { id: 't2', name: 'Backend', memberCount: 6, myRole: null, capabilities: { canManageTeam: true, canDelete: true }, members: [] },
  ],
  boards: [],
}

beforeEach(() => {
  getDashboard.mockReset()
  addTeamMembers.mockReset()
  createTeam.mockReset()
  changeMemberRole.mockReset()
  removeTeamMember.mockReset()
  deleteTeam.mockReset()
})

describe('TeamsPage', () => {
  test('shows a skeleton grid while loading', () => {
    getDashboard.mockReturnValue(new Promise(() => {}))
    const { container } = render(<TeamsPage user={{ name: 'Swathesh' }} />)

    expect(container.querySelectorAll('.lib-skeleton').length).toBeGreaterThan(0)
  })

  test('renders every team once loaded', async () => {
    getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
    render(<TeamsPage user={{ name: 'Swathesh' }} />)

    expect(await screen.findByRole('heading', { name: 'Design' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Backend' })).toBeInTheDocument()
  })

  test('says so when the user has no teams at all', async () => {
    getDashboard.mockResolvedValue({ workspaces: [], stats: {} })
    render(<TeamsPage user={{ name: 'Swathesh' }} />)

    expect(await screen.findByText(/No teams yet/)).toBeInTheDocument()
  })

  test('reports a failure instead of an empty grid', async () => {
    getDashboard.mockRejectedValue(new Error('network'))
    render(<TeamsPage user={{ name: 'Swathesh' }} />)

    expect(await screen.findByText(/Couldn't load your teams/)).toBeInTheDocument()
  })

  test('filters the grid from the top-bar search', async () => {
    getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
    render(<TeamsPage user={{ name: 'Swathesh' }} />)
    await screen.findByRole('heading', { name: 'Design' })

    await userEvent.type(screen.getByRole('textbox', { name: 'Search teams' }), 'backend')

    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Design' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { name: 'Backend' })).toBeInTheDocument()
  })

  test('says when a search matches nothing', async () => {
    getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
    render(<TeamsPage user={{ name: 'Swathesh' }} />)
    await screen.findByRole('heading', { name: 'Design' })

    await userEvent.type(screen.getByRole('textbox', { name: 'Search teams' }), 'zzz')

    expect(await screen.findByText(/No teams match/)).toBeInTheDocument()
  })

  test('reorders the grid when the sort changes', async () => {
    getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
    const { container } = render(<TeamsPage user={{ name: 'Swathesh' }} />)
    await screen.findByRole('heading', { name: 'Design' })

    const names = () => [...container.querySelectorAll('.lib-name')].map(n => n.textContent)
    expect(names()).toEqual(['Backend', 'Design'])

    await userEvent.click(screen.getByRole('button', { name: 'Sort teams' }))
    await userEvent.click(screen.getByRole('menuitem', { name: /Most members/ }))

    expect(names()).toEqual(['Backend', 'Design'])
    expect(screen.getByText(/sorted by most members/)).toBeInTheDocument()
  })

  test('switches between grouped and flat arrangements', async () => {
    getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
    const { container } = render(<TeamsPage user={{ name: 'Swathesh' }} />)
    await screen.findByRole('heading', { name: 'Design' })

    expect(screen.getByRole('region', { name: 'Product Core' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'All teams' }))

    expect(screen.queryByRole('region', { name: 'Product Core' })).not.toBeInTheDocument()
    expect(container.querySelectorAll('.tms-card')).toHaveLength(2)
  })

  test('scales every meter against the largest team, not the visible one', async () => {
    getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
    const { container } = render(<TeamsPage user={{ name: 'Swathesh' }} />)
    await screen.findByRole('heading', { name: 'Design' })

    // Filtering away the 6-person team must not rescale the 4-person one.
    await userEvent.type(screen.getByRole('textbox', { name: 'Search teams' }), 'design')
    await waitFor(() => expect(container.querySelectorAll('.tms-card')).toHaveLength(1))

    expect(container.querySelector('.tms-meter i').style.getPropertyValue('--w')).toBe('67%')
  })

  test('routes rail clicks for other pages but not its own', async () => {
    getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
    const onNavigate = vi.fn()
    render(<TeamsPage user={{ name: 'Swathesh' }} onNavigate={onNavigate} />)
    await screen.findByRole('heading', { name: 'Design' })

    const rail = () => within(screen.getByRole('navigation', { name: 'Primary' }))
    const openRail = () => userEvent.click(screen.getByRole('button', { name: 'CollabKanban, open sidebar' }))

    await openRail()

    await userEvent.click(rail().getByRole('button', { name: 'Teams' }))
    expect(onNavigate).not.toHaveBeenCalled()

    // Picking any item puts the drawer away, so it is opened again.
    await openRail()
    await userEvent.click(rail().getByRole('button', { name: 'Boards' }))
    expect(onNavigate).toHaveBeenCalledWith('boards')
  })

  describe('adding members', () => {
    const dan = { userId: 12, name: 'Dan Kite', email: 'dan@example.com' }
    const managed = (canManageTeam = true) => ({
      ...workspace,
      people: [dan],
      teams: [{ id: 3, name: 'Design', memberCount: 0, members: [], capabilities: { canManageTeam } }],
    })

    test('offers add members when the team says it can be managed', async () => {
      getDashboard.mockResolvedValue({ workspaces: [managed(true)], stats: {} })
      render(<TeamsPage user={{ name: 'Swathesh' }} />)

      expect(await screen.findByRole('button', { name: 'Add members to Design' })).toBeEnabled()
    })

    test('shows it disabled, with the reason, when it cannot', async () => {
      getDashboard.mockResolvedValue({ workspaces: [managed(false)], stats: {} })
      render(<TeamsPage user={{ name: 'Swathesh' }} />)

      const add = await screen.findByRole('button', { name: 'Add members to Design' })
      expect(add).toHaveAttribute('aria-disabled', 'true')
      expect(add).toHaveAccessibleDescription('Only Team Leaders and workspace managers can add people')
    })

    test('adds the picked people with the chosen role, reloads and confirms', async () => {
      getDashboard.mockResolvedValue({ workspaces: [managed()], stats: {} })
      addTeamMembers.mockResolvedValue({ added: [12], failed: [] })
      render(<TeamsPage user={{ name: 'Swathesh' }} />)

      await userEvent.click(await screen.findByRole('button', { name: 'Add members to Design' }))
      await userEvent.click(screen.getByRole('checkbox', { name: /Dan Kite/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Add 1 member' }))

      expect(addTeamMembers).toHaveBeenCalledWith(3, [12], 'MEMBER')
      expect(await screen.findByText('Added 1 member to Design')).toBeInTheDocument()
      expect(getDashboard).toHaveBeenCalledTimes(2)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    test('sends the role picked in the dialog', async () => {
      getDashboard.mockResolvedValue({ workspaces: [managed()], stats: {} })
      addTeamMembers.mockResolvedValue({ added: [12], failed: [] })
      render(<TeamsPage user={{ name: 'Swathesh' }} />)

      await userEvent.click(await screen.findByRole('button', { name: 'Add members to Design' }))
      await userEvent.selectOptions(screen.getByLabelText('Role for the people you add'), 'Can manage')
      await userEvent.click(screen.getByRole('checkbox', { name: /Dan Kite/ }))
      await userEvent.click(screen.getByRole('button', { name: 'Add 1 member' }))

      expect(addTeamMembers).toHaveBeenCalledWith(3, [12], 'TEAM_LEADER')
    })
  })

  describe('creating teams', () => {
    test('offers new team to workspace managers', async () => {
      getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
      render(<TeamsPage user={{ name: 'Swathesh' }} />)

      expect(await screen.findByRole('button', { name: 'New team' })).toBeEnabled()
    })

    test('shows it disabled with the reason when no workspace allows it', async () => {
      getDashboard.mockResolvedValue({
        workspaces: [{ ...workspace, isManager: false, capabilities: {} }],
        stats: {},
      })
      render(<TeamsPage user={{ name: 'Swathesh' }} />)
      await screen.findByRole('heading', { name: 'Design' })

      const button = screen.getByRole('button', { name: 'New team' })
      expect(button).toBeDisabled()
      expect(button).toHaveAccessibleDescription('Only workspace managers can create teams')
    })

    test('creates the team, reloads the teams and confirms', async () => {
      getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
      createTeam.mockResolvedValue({ teamId: 9, teamName: 'QA', count: 1 })
      render(<TeamsPage user={{ name: 'Swathesh' }} />)

      await userEvent.click(await screen.findByRole('button', { name: 'New team' }))
      await userEvent.type(screen.getByLabelText('Team name'), 'QA')
      await userEvent.click(screen.getByRole('button', { name: 'Create team' }))

      expect(createTeam).toHaveBeenCalledWith({ name: 'QA', workspaceId: 1 })
      expect(await screen.findByText('Created QA in Product Core')).toBeInTheDocument()
      expect(getDashboard).toHaveBeenCalledTimes(2)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })
  })

  describe('managing people', () => {
    const sara = { userId: 11, name: 'Sara Nolan', email: 'sara@example.com', role: 'TEAM_LEADER' }
    const dan = { userId: 12, name: 'Dan Kite', email: 'dan@example.com', role: 'MEMBER' }
    const team = (caps = {}, myRole = 'TEAM_LEADER') => ({
      id: 3,
      name: 'Design',
      memberCount: 2,
      members: [sara, dan],
      myRole,
      capabilities: { canManageTeam: true, canDelete: false, ...caps },
    })
    const ws = (t, extra = {}) => ({ ...workspace, isManager: false, capabilities: {}, teams: [t], ...extra })
    const me = { name: 'sara', email: 'Sara@Example.com' }

    const openPeople = async () => {
      await userEvent.click(await screen.findByRole('button', { name: 'People in Design' }))
      return screen.getByRole('dialog', { name: 'People in Design' })
    }

    test('changes a member\'s role with PUT and reloads', async () => {
      getDashboard.mockResolvedValue({ workspaces: [ws(team())], stats: {} })
      changeMemberRole.mockResolvedValue({})
      render(<TeamsPage user={me} />)
      const dialog = await openPeople()

      await userEvent.selectOptions(within(dialog).getByLabelText('Role for Dan Kite'), 'Can view')

      expect(changeMemberRole).toHaveBeenCalledWith(3, 12, 'VIEWER')
      await waitFor(() => expect(getDashboard).toHaveBeenCalledTimes(2))
    })

    test('shows the member\'s current role as a label', async () => {
      getDashboard.mockResolvedValue({ workspaces: [ws(team())], stats: {} })
      render(<TeamsPage user={me} />)
      const dialog = await openPeople()

      expect(within(dialog).getByLabelText('Role for Sara Nolan')).toHaveDisplayValue('Can manage')
      expect(within(dialog).getByLabelText('Role for Dan Kite')).toHaveDisplayValue('Can edit')
    })

    test('shows the server\'s 409 message inline when the last leader is demoted', async () => {
      const message = 'A team needs at least one Team Leader. Make someone else Team Leader first.'
      getDashboard.mockResolvedValue({ workspaces: [ws(team())], stats: {} })
      changeMemberRole.mockRejectedValue(new Error(message))
      render(<TeamsPage user={me} />)
      const dialog = await openPeople()

      await userEvent.selectOptions(within(dialog).getByLabelText('Role for Sara Nolan'), 'Can edit')

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(message)
      expect(getDashboard).toHaveBeenCalledTimes(1)
    })

    test('removes someone else with DELETE /team/removeMember', async () => {
      getDashboard.mockResolvedValue({ workspaces: [ws(team())], stats: {} })
      removeTeamMember.mockResolvedValue({})
      render(<TeamsPage user={me} />)
      const dialog = await openPeople()

      await userEvent.click(within(dialog).getByRole('button', { name: 'Remove Dan Kite' }))

      expect(removeTeamMember).toHaveBeenCalledWith(3, 12)
      await waitFor(() => expect(getDashboard).toHaveBeenCalledTimes(2))
    })

    test('offers Leave team on your own row, matched by email, instead of Remove', async () => {
      getDashboard.mockResolvedValue({ workspaces: [ws(team())], stats: {} })
      removeTeamMember.mockResolvedValue({})
      render(<TeamsPage user={me} />)
      const dialog = await openPeople()

      expect(within(dialog).queryByRole('button', { name: 'Remove Sara Nolan' })).not.toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Leave team' }))

      expect(removeTeamMember).toHaveBeenCalledWith(3, 11)
      expect(await screen.findByText('You left Design')).toBeInTheDocument()
    })

    test('finds yourself by the workspace\'s me, even with a different token email', async () => {
      getDashboard.mockResolvedValue({ workspaces: [ws(team(), { me: { userId: 12, name: 'Dan Kite', email: 'dan@example.com' } })], stats: {} })
      render(<TeamsPage user={{ email: 'someone-else@example.com' }} />)
      const dialog = await openPeople()

      expect(within(dialog).getByText('Dan Kite (you)')).toBeInTheDocument()
    })

    test('a failed reload after a successful change keeps the page and says so', async () => {
      getDashboard
        .mockResolvedValueOnce({ workspaces: [ws(team())], stats: {} })
        .mockRejectedValueOnce(new Error('network'))
      removeTeamMember.mockResolvedValue({})
      render(<TeamsPage user={me} />)
      const dialog = await openPeople()

      await userEvent.click(within(dialog).getByRole('button', { name: 'Remove Dan Kite' }))

      expect(await screen.findByText(/could not be refreshed/)).toBeInTheDocument()
      expect(screen.queryByText(/Couldn't load your teams/)).not.toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Design' })).toBeInTheDocument()
    })

    test('shows a leave error inline', async () => {
      getDashboard.mockResolvedValue({ workspaces: [ws(team())], stats: {} })
      removeTeamMember.mockRejectedValue(new Error('A team needs at least one Team Leader. Make someone else Team Leader first.'))
      render(<TeamsPage user={me} />)
      const dialog = await openPeople()

      await userEvent.click(within(dialog).getByRole('button', { name: 'Leave team' }))

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(/at least one Team Leader/)
    })

    test('a plain member sees disabled controls with their reasons, but can still leave', async () => {
      const t = team({ canManageTeam: false }, 'MEMBER')
      getDashboard.mockResolvedValue({ workspaces: [ws(t)], stats: {} })
      render(<TeamsPage user={{ email: 'dan@example.com' }} />)
      const dialog = await openPeople()

      const select = within(dialog).getByLabelText('Role for Sara Nolan')
      expect(select).toBeDisabled()
      expect(select).toHaveAccessibleDescription('Only Team Leaders and workspace managers can change roles')
      const remove = within(dialog).getByRole('button', { name: 'Remove Sara Nolan' })
      expect(remove).toHaveAttribute('aria-disabled', 'true')
      expect(remove).toHaveAccessibleDescription('Only Team Leaders and workspace managers can remove people')
      expect(within(dialog).getByRole('button', { name: 'Leave team' })).toBeEnabled()
    })

    test('delete team is disabled with its reason for non-managers', async () => {
      getDashboard.mockResolvedValue({ workspaces: [ws(team())], stats: {} })
      render(<TeamsPage user={me} />)
      const dialog = await openPeople()

      const del = within(dialog).getByRole('button', { name: 'Delete team' })
      expect(del).toHaveAttribute('aria-disabled', 'true')
      expect(del).toHaveAccessibleDescription('Only workspace managers can delete this team')
    })

    describe('deleting a team', () => {
      const managerWs = () => ws(team({ canDelete: true }), { isManager: true })

      const openDelete = async () => {
        const people = await openPeople()
        await userEvent.click(within(people).getByRole('button', { name: 'Delete team' }))
        return screen.getByRole('dialog', { name: 'Delete Design' })
      }

      test('keeps the button disabled until the exact name is typed', async () => {
        getDashboard.mockResolvedValue({ workspaces: [managerWs()], stats: {} })
        render(<TeamsPage user={me} />)
        const dialog = await openDelete()
        const confirm = within(dialog).getByRole('button', { name: 'Delete team' })
        const input = within(dialog).getByLabelText(/Type Design to confirm/)

        expect(confirm).toBeDisabled()
        await userEvent.type(input, 'design')
        expect(confirm).toBeDisabled()
        await userEvent.clear(input)
        await userEvent.type(input, 'Design ')
        expect(confirm).toBeDisabled()
        await userEvent.clear(input)
        await userEvent.type(input, 'Design')
        expect(confirm).toBeEnabled()
      })

      test('deletes with the typed name, reloads and confirms', async () => {
        getDashboard.mockResolvedValue({ workspaces: [managerWs()], stats: {} })
        deleteTeam.mockResolvedValue({})
        render(<TeamsPage user={me} />)
        const dialog = await openDelete()

        await userEvent.type(within(dialog).getByLabelText(/Type Design to confirm/), 'Design')
        await userEvent.click(within(dialog).getByRole('button', { name: 'Delete team' }))

        expect(deleteTeam).toHaveBeenCalledWith(3, 'Design')
        expect(await screen.findByText('Deleted Design')).toBeInTheDocument()
        await waitFor(() => expect(getDashboard).toHaveBeenCalledTimes(2))
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      })

      test('shows the server error and stays open', async () => {
        getDashboard.mockResolvedValue({ workspaces: [managerWs()], stats: {} })
        deleteTeam.mockRejectedValue(new Error('Type the team name to confirm'))
        render(<TeamsPage user={me} />)
        const dialog = await openDelete()

        await userEvent.type(within(dialog).getByLabelText(/Type Design to confirm/), 'Design')
        await userEvent.click(within(dialog).getByRole('button', { name: 'Delete team' }))

        expect(await within(dialog).findByRole('alert')).toHaveTextContent('Type the team name to confirm')
        expect(screen.getByRole('dialog', { name: 'Delete Design' })).toBeInTheDocument()
      })
    })
  })
})

describe('TeamsPage join requests', () => {
  test('the badge opens the inbox and a decision refreshes the teams', async () => {
    const withPending = { ...workspace, teams: [{ ...workspace.teams[0], id: 7, pendingRequests: 1 }] }
    getDashboard.mockResolvedValue({ workspaces: [withPending], stats: {} })
    const fetchMock = vi.fn(async (url, opts = {}) => {
      const ok = body => ({ ok: true, status: 200, json: async () => body })
      if (String(url).endsWith('/teams/7/join-requests')) {
        return ok([{ requestId: 3, user: { userId: 9, userName: 'Bob', userEmail: 'b@x.io' }, requestedRole: 'MEMBER', invitedBy: null, version: 1 }])
      }
      return ok({})
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<TeamsPage user={{ name: 'Swathesh' }} />)

    await userEvent.click(await screen.findByRole('button', { name: '1 pending request for Design' }))
    const dialog = await screen.findByRole('dialog', { name: 'Join requests' })
    const calls = getDashboard.mock.calls.length
    await userEvent.click(await within(dialog).findByRole('button', { name: 'Approve Bob' }))
    await waitFor(() => expect(getDashboard.mock.calls.length).toBeGreaterThan(calls))
    vi.unstubAllGlobals()
  })
})

test('opens the team it was asked for, and says so once', async () => {
  getDashboard.mockResolvedValue({ workspaces: [workspace], stats: {} })
  const onTeamShown = vi.fn()
  render(<TeamsPage user={{ name: 'Swathesh' }} initialTeamKey="1-t2" onTeamShown={onTeamShown} />)
  expect(await screen.findByRole('dialog', { name: /Backend/ })).toBeInTheDocument()
  expect(onTeamShown).toHaveBeenCalledTimes(1)
})
