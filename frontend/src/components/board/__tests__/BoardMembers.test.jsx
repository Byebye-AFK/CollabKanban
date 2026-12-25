import React from 'react'
import { describe, test, expect, vi, afterEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BoardMembers from '../BoardMembers'

const person = (id, name) => ({ userId: id, name, email: `${name.split(' ')[0].toLowerCase()}@example.com` })

const SARA = person(11, 'Sara Nolan')
const DAN = person(12, 'Dan Kite')
const ARIA = person(13, 'Aria Patel')
const MILES = person(14, 'Miles Fox')
const NINA = person(15, 'Nina Cole')
const LEO = person(16, 'Leo Brand')

const trigger = (name) => screen.getByRole('button', { name })

describe('BoardMembers', () => {
  test('names the team and counts its members on the trigger', () => {
    render(<BoardMembers teamName="Design" members={[SARA, DAN, ARIA]} />)

    expect(trigger('Design team, 3 members')).toBeInTheDocument()
  })

  test('uses the singular for a team of one', () => {
    render(<BoardMembers teamName="Design" members={[SARA]} />)

    expect(trigger('Design team, 1 member')).toBeInTheDocument()
  })

  test('shows initials for each member up to the limit', () => {
    render(<BoardMembers teamName="Design" members={[SARA, DAN]} />)

    expect(screen.getByText('SN')).toBeInTheDocument()
    expect(screen.getByText('DK')).toBeInTheDocument()
  })

  test('collapses the rest into a +N chip', () => {
    render(<BoardMembers teamName="Design" members={[SARA, DAN, ARIA, MILES, NINA, LEO]} />)

    expect(screen.getByText('+2')).toBeInTheDocument()
    expect(screen.queryByText('NC')).not.toBeInTheDocument()
  })

  test('keeps the list closed until asked', () => {
    render(<BoardMembers teamName="Design" members={[SARA]} />)

    expect(screen.queryByText('sara@example.com')).not.toBeInTheDocument()
    expect(trigger('Design team, 1 member')).toHaveAttribute('aria-expanded', 'false')
  })

  test('lists every member with their email once opened', async () => {
    const user = userEvent.setup()
    render(<BoardMembers teamName="Design" members={[SARA, DAN, ARIA, MILES, NINA, LEO]} />)

    await user.click(trigger('Design team, 6 members'))

    expect(screen.getByText('Leo Brand')).toBeInTheDocument()
    expect(screen.getByText('leo@example.com')).toBeInTheDocument()
    expect(trigger('Design team, 6 members')).toHaveAttribute('aria-expanded', 'true')
  })

  test('says so when the team has nobody yet', async () => {
    const user = userEvent.setup()
    render(<BoardMembers teamName="Design" members={[]} />)

    await user.click(trigger('Design team, 0 members'))

    expect(screen.getByText('No members yet.')).toBeInTheDocument()
  })

  test('closes the list on Escape', async () => {
    const user = userEvent.setup()
    render(<BoardMembers teamName="Design" members={[SARA]} />)
    await user.click(trigger('Design team, 1 member'))

    await user.keyboard('{Escape}')

    expect(screen.queryByText('sara@example.com')).not.toBeInTheDocument()
  })

  test('closes the list when clicking elsewhere', async () => {
    const user = userEvent.setup()
    render(
      <div>
        <button>Elsewhere</button>
        <BoardMembers teamName="Design" members={[SARA]} />
      </div>,
    )
    await user.click(trigger('Design team, 1 member'))

    await user.click(screen.getByRole('button', { name: 'Elsewhere' }))

    expect(screen.queryByText('sara@example.com')).not.toBeInTheDocument()
  })

  test('offers Add people only when the caller may add them', () => {
    const { rerender } = render(<BoardMembers teamName="Design" members={[SARA]} />)
    expect(screen.queryByRole('button', { name: 'Add people' })).not.toBeInTheDocument()

    rerender(<BoardMembers teamName="Design" members={[SARA]} onAddPeople={() => {}} />)
    expect(screen.getByRole('button', { name: 'Add people' })).toBeInTheDocument()
  })

  test('calls back when Add people is clicked', async () => {
    const user = userEvent.setup()
    const onAddPeople = vi.fn()
    render(<BoardMembers teamName="Design" members={[SARA]} onAddPeople={onAddPeople} />)

    await user.click(screen.getByRole('button', { name: 'Add people' }))

    expect(onAddPeople).toHaveBeenCalledTimes(1)
  })
})

test('has a separate count for small screens, where only two avatars show', () => {
  const members = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'].map((name, userId) => ({ userId, name }))
  const { container } = render(<BoardMembers teamName="Design" members={members} />)
  expect(container.querySelector('.brd-more-narrow')).toHaveTextContent('+4')
  expect(container.querySelector('.brd-more-wide')).toHaveTextContent('+2')
})

describe('BoardMembers roles and removing', () => {
  const LEADER = { ...SARA, role: 'TEAM_LEADER' }
  const MEMBER = { ...DAN, role: 'MEMBER' }
  const VIEWER = { ...ARIA, role: 'VIEWER' }
  const me = { userId: SARA.userId }

  async function openList(props = {}) {
    const user = userEvent.setup()
    render(<BoardMembers teamName="Design" members={[LEADER, MEMBER, VIEWER]} me={me} {...props} />)
    await user.click(trigger('Design team, 3 members'))
    return user
  }

  afterEach(() => vi.restoreAllMocks())

  test('says beside each person what they may do', async () => {
    await openList()

    const rows = screen.getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Can manage')
    expect(rows[1]).toHaveTextContent('Can edit')
    expect(rows[2]).toHaveTextContent('Can view')
  })

  test('offers no Remove to someone who may not manage the team', async () => {
    await openList()

    expect(screen.queryByRole('button', { name: /^Remove/ })).not.toBeInTheDocument()
  })

  test('offers Remove for everyone but yourself', async () => {
    await openList({ onRemove: vi.fn() })

    expect(screen.queryByRole('button', { name: 'Remove Sara Nolan' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Dan Kite' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Remove Aria Patel' })).toBeInTheDocument()
    expect(screen.getByText('Sara Nolan (you)')).toBeInTheDocument()
  })

  test('removes a person only after they confirm', async () => {
    const onRemove = vi.fn().mockResolvedValue()
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const user = await openList({ onRemove })

    await user.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))
    expect(confirm.mock.calls[0][0]).toMatch(/Dan Kite from the Design team[^]*need a new invite/)
    expect(onRemove).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))
    expect(onRemove.mock.calls).toEqual([[DAN.userId]])
    expect(trigger('Design team, 3 members')).toHaveFocus()
  })

  test('sends one request at a time', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onRemove = vi.fn(() => new Promise(() => {}))
    const user = await openList({ onRemove })

    await user.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))
    await user.click(screen.getByRole('button', { name: 'Remove Aria Patel' }))

    expect(onRemove).toHaveBeenCalledTimes(1)
  })

  test('opens again to show a refusal that arrives after the list was closed', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    let refuse
    const user = await openList({ onRemove: () => new Promise((_, reject) => { refuse = reject }) })
    await user.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))
    await user.keyboard('{Escape}')

    await act(async () => refuse(new Error('Not allowed')))

    expect(screen.getByRole('alert')).toHaveTextContent('Not allowed')
  })

  test('leaves focus alone when the person has moved on before the answer', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    let answer
    const user = await openList({ onRemove: () => new Promise(resolve => { answer = resolve }) })
    const other = document.body.appendChild(document.createElement('input'))
    await user.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))
    await user.click(other)

    await act(async () => answer())

    expect(other).toHaveFocus()
    other.remove()
  })

  test('shows why a removal was refused and keeps the list open', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onRemove = vi.fn().mockRejectedValue(new Error('A team needs at least one Team Leader'))
    const user = await openList({ onRemove })

    await user.click(screen.getByRole('button', { name: 'Remove Dan Kite' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('A team needs at least one Team Leader')
    expect(screen.getByRole('button', { name: 'Remove Dan Kite' })).toBeEnabled()
  })
})
