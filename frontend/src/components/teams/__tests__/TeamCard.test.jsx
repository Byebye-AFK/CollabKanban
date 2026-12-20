import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TeamCard from '../TeamCard'

const team = (overrides = {}) => ({
  id: 't1',
  name: 'Design',
  workspaceName: 'Product Core',
  workspaceId: 1,
  memberCount: 4,
  myRole: 'TEAM_LEADER',
  isManager: false,
  capabilities: { canManageTeam: true },
  ...overrides,
})

describe('TeamCard', () => {
  test('names the team and the workspace it belongs to', () => {
    render(<TeamCard team={team()} largest={6} />)

    expect(screen.getByRole('heading', { name: 'Design' })).toBeInTheDocument()
    expect(screen.getByText('Product Core')).toBeInTheDocument()
  })

  test('shows the member count with a pluralised label', () => {
    render(<TeamCard team={team()} largest={6} />)

    expect(screen.getByText('4')).toBeInTheDocument()
    expect(screen.getByText('members')).toBeInTheDocument()
  })

  test('uses the singular for a one-person team', () => {
    render(<TeamCard team={team({ memberCount: 1 })} largest={6} />)

    expect(screen.getByText('member')).toBeInTheDocument()
  })

  test('describes itself in full for assistive technology', () => {
    render(<TeamCard team={team()} largest={6} />)

    expect(screen.getByLabelText('Design in Product Core, 4 members')).toBeInTheDocument()
  })

  test('says when a team has no members yet', () => {
    render(<TeamCard team={team({ memberCount: 0 })} largest={6} />)

    expect(screen.getByLabelText(/No members yet/)).toBeInTheDocument()
  })

  test('scales the meter against the largest team, not against 100', () => {
    const { container } = render(<TeamCard team={team({ memberCount: 3 })} largest={6} />)

    expect(container.querySelector('.tms-meter i').style.getPropertyValue('--w')).toBe('50%')
  })

  test('shows an empty meter for a team with no members', () => {
    const { container } = render(<TeamCard team={team({ memberCount: 0 })} largest={6} />)

    expect(container.querySelector('.tms-meter i').style.getPropertyValue('--w')).toBe('0%')
  })

  test('shows the role label for the user\'s team role, not the enum', () => {
    const { rerender } = render(<TeamCard team={team({ myRole: 'MEMBER' })} largest={6} />)
    expect(screen.getByText('Can edit')).toBeInTheDocument()

    rerender(<TeamCard team={team({ myRole: 'VIEWER' })} largest={6} />)
    expect(screen.getByText('Can view')).toBeInTheDocument()
    expect(screen.queryByText(/VIEWER|viewer/)).not.toBeInTheDocument()
  })

  test('says Manager for a workspace manager', () => {
    render(<TeamCard team={team({ isManager: true, myRole: null })} largest={6} />)

    expect(screen.getByText('Manager')).toBeInTheDocument()
  })

  test('disables Add with an accessible reason when the team cannot be managed', () => {
    render(<TeamCard team={team({ capabilities: { canManageTeam: false } })} largest={6} onAddMembers={vi.fn()} />)

    const add = screen.getByRole('button', { name: 'Add members to Design' })
    expect(add).toHaveAttribute('aria-disabled', 'true')
    expect(add).toHaveAttribute('title', 'Only Team Leaders and workspace managers can add people')
    expect(add).toHaveAccessibleDescription('Only Team Leaders and workspace managers can add people')
  })

  test('a refused Add stays focusable and does not fire', async () => {
    const onAddMembers = vi.fn()
    render(<TeamCard team={team({ capabilities: { canManageTeam: false } })} largest={6} onAddMembers={onAddMembers} />)
    const add = screen.getByRole('button', { name: 'Add members to Design' })

    await userEvent.tab()
    await userEvent.tab()
    expect(add).toBeEnabled()
    await userEvent.click(add)

    expect(onAddMembers).not.toHaveBeenCalled()
  })

  test('treats missing capabilities as not allowed', () => {
    render(<TeamCard team={team({ capabilities: undefined })} largest={6} onAddMembers={vi.fn()} />)

    expect(screen.getByRole('button', { name: 'Add members to Design' })).toHaveAttribute('aria-disabled', 'true')
  })

  test('opens the people dialog through onManage', async () => {
    const onManage = vi.fn()
    const t = team()
    render(<TeamCard team={t} largest={6} onManage={onManage} />)

    await userEvent.click(screen.getByRole('button', { name: 'People in Design' }))

    expect(onManage).toHaveBeenCalledWith(t)
  })

  test('offers no add button unless the page passes a handler', () => {
    render(<TeamCard team={team()} largest={6} />)

    expect(screen.queryByRole('button', { name: /Add members/ })).not.toBeInTheDocument()
  })

  test('calls back with the team when add members is clicked', async () => {
    const onAddMembers = vi.fn()
    const t = team()
    render(<TeamCard team={t} largest={6} onAddMembers={onAddMembers} />)

    await userEvent.click(screen.getByRole('button', { name: 'Add members to Design' }))

    expect(onAddMembers).toHaveBeenCalledWith(t)
  })
})

describe('TeamCard pending requests', () => {
  test('shows a labelled badge that opens the requests', async () => {
    const onReview = vi.fn()
    const t = team({ pendingRequests: 3 })
    render(<TeamCard team={t} largest={6} onReviewRequests={onReview} />)
    await userEvent.click(screen.getByRole('button', { name: '3 pending requests for Design' }))
    expect(onReview).toHaveBeenCalledWith(t)
  })

  test('no badge when there are none', () => {
    render(<TeamCard team={team({ pendingRequests: 0 })} largest={6} onReviewRequests={() => {}} />)
    expect(screen.queryByRole('button', { name: /pending request/ })).not.toBeInTheDocument()
  })
})
