import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TeamMembersModal, { isSelf } from '../TeamMembersModal'

const sara = { userId: 11, name: 'Sara Nolan', email: 'sara@example.com', role: 'TEAM_LEADER' }
const dan = { userId: 12, name: 'Dan Kite', email: 'dan@example.com', role: 'MEMBER' }

const team = (over = {}) => ({
  id: 3,
  name: 'Design',
  workspaceName: 'Product Core',
  members: [sara, dan],
  me: { userId: 11, name: 'Sara Nolan', email: 'other@example.com' },
  capabilities: { canManageTeam: true, canDelete: true },
  ...over,
})

const setup = (props = {}) => {
  const handlers = {
    onChangeRole: vi.fn().mockResolvedValue({}),
    onRemove: vi.fn().mockResolvedValue({}),
    onDeleteTeam: vi.fn(),
    onClose: vi.fn(),
  }
  render(<TeamMembersModal team={team()} {...handlers} {...props} />)
  return handlers
}

describe('isSelf', () => {
  test('matches by me.userId even when emails differ', () => {
    expect(isSelf(sara, { userId: 11, email: 'x@y.z' }, 'nobody@example.com')).toBe(true)
    expect(isSelf(dan, { userId: 11 }, 'dan@example.com')).toBe(false)
  })

  test('falls back to a trimmed, case-insensitive email only when me is missing', () => {
    expect(isSelf(dan, null, '  Dan@Example.com ')).toBe(true)
    expect(isSelf(dan, undefined, 'sara@example.com')).toBe(false)
  })

  test('a token with no email matches no one', () => {
    expect(isSelf(dan, null, undefined)).toBe(false)
    expect(isSelf(dan, null, '   ')).toBe(false)
    expect(isSelf({ userId: 5, name: 'No Email' }, null, '')).toBe(false)
  })
})

describe('TeamMembersModal', () => {
  test('marks and offers Leave team on the row me.userId points at', () => {
    setup()

    expect(screen.getByText('Sara Nolan (you)')).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Leave team' })).toHaveLength(1)
    expect(screen.queryByRole('button', { name: 'Remove Sara Nolan' })).not.toBeInTheDocument()
  })

  test('with no me, uses the token email', () => {
    setup({ team: team({ me: null }), selfEmail: 'DAN@example.com' })

    expect(screen.getByText('Dan Kite (you)')).toBeInTheDocument()
  })

  test('with no me and no email, nobody is you and everyone else can be removed', () => {
    setup({ team: team({ me: null }), selfEmail: undefined })

    expect(screen.queryByRole('button', { name: 'Leave team' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Sara Nolan' })).toBeInTheDocument()
  })

  test('changes a role through the callback', async () => {
    const { onChangeRole } = setup()

    await userEvent.selectOptions(screen.getByLabelText('Role for Dan Kite'), 'Can view')

    expect(onChangeRole).toHaveBeenCalledWith(12, 'VIEWER')
  })

  test('a member without a role shows a placeholder, not "Can edit"', () => {
    setup({ team: team({ members: [{ userId: 12, name: 'Dan Kite', email: 'd@x.y' }] }) })

    expect(screen.getByLabelText('Role for Dan Kite')).toHaveDisplayValue('Role unknown')
  })

  test('shows a rejected action inline', async () => {
    const { onRemove } = setup()
    onRemove.mockRejectedValue(new Error('A team needs at least one Team Leader.'))

    await userEvent.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('at least one Team Leader')
  })

  test('refused controls are aria-disabled and do nothing when clicked', async () => {
    const { onRemove } = setup({ team: team({ capabilities: { canManageTeam: false } }) })

    const remove = screen.getByRole('button', { name: 'Remove Dan Kite' })
    expect(remove).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(remove)

    expect(onRemove).not.toHaveBeenCalled()
    expect(screen.getByText(/Only Team Leaders and workspace managers can add people, change roles or remove them/)).toBeInTheDocument()
  })

  test('Escape and Close are ignored while a request is in flight', async () => {
    let finish
    const onRemove = vi.fn(() => new Promise(r => { finish = r }))
    const { onClose } = setup({ onRemove })

    await userEvent.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => { finish({}) })
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('does not update state after unmounting mid-request', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    let fail
    const onRemove = vi.fn(() => new Promise((_, rej) => { fail = rej }))
    const { unmount } = render(
      <TeamMembersModal team={team()} onChangeRole={vi.fn()} onRemove={onRemove} onClose={vi.fn()} />,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))
    unmount()
    await act(async () => { fail(new Error('late')) })

    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  test('Delete team is aria-disabled with its reason without canDelete', () => {
    setup({ team: team({ capabilities: { canManageTeam: true, canDelete: false } }) })

    const del = screen.getByRole('button', { name: 'Delete team' })
    expect(del).toHaveAttribute('aria-disabled', 'true')
    expect(del).toHaveAccessibleDescription('Only workspace managers can delete this team')
  })

  test('Delete team hands the team to onDeleteTeam when allowed', async () => {
    const { onDeleteTeam } = setup()

    await userEvent.click(screen.getByRole('button', { name: 'Delete team' }))

    expect(onDeleteTeam).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }))
  })
})
