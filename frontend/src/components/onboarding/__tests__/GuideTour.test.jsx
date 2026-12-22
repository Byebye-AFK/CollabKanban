import React from 'react'
import { expect, test, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import GuideTour from '../GuideTour'
import { homeSteps } from '../steps'

const steps = [
  { target: '#one', title: 'First', body: 'Do one' },
  { target: '#missing', title: 'Second', body: 'Do two', note: 'Later' },
]
const show = (props = {}) => {
  const onClose = vi.fn()
  const onDone = vi.fn()
  render(<><button id="one">One</button><GuideTour steps={steps} onClose={onClose} onDone={onDone} {...props} /></>)
  return { onClose, onDone }
}

test('walks forward and back, then finishes', async () => {
  const { onClose, onDone } = show({ doneLabel: 'Finish' })
  expect(screen.getByRole('dialog', { name: 'First' })).toHaveAccessibleDescription('Do one')
  expect(document.querySelector('.gd-ring')).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Next' }))
  expect(screen.getByRole('dialog', { name: 'Second' })).toHaveTextContent('Later')
  expect(screen.getByRole('img', { name: 'Step 2 of 2' })).toBeInTheDocument()

  await userEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByRole('dialog', { name: 'First' })).toBeInTheDocument()
  await userEvent.keyboard('{ArrowRight}')
  await userEvent.click(screen.getByRole('button', { name: 'Finish' }))
  expect(onClose).toHaveBeenCalledTimes(1)
  expect(onDone).toHaveBeenCalledTimes(1)
})

test('centres the card when its target is not on the page', async () => {
  show()
  await userEvent.keyboard('{ArrowRight}')
  expect(screen.getByRole('dialog')).toHaveClass('is-centred')
  expect(document.querySelector('.gd-ring')).not.toBeInTheDocument()
})

test('Skip and Escape close it without finishing', async () => {
  const { onClose, onDone } = show()
  await userEvent.click(screen.getByRole('button', { name: 'Skip' }))
  await userEvent.keyboard('{Escape}')
  expect(onClose).toHaveBeenCalledTimes(2)
  expect(onDone).not.toHaveBeenCalled()
})

test('Tab stays inside the card', async () => {
  show()
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus()
  await userEvent.tab()
  expect(screen.getByRole('button', { name: 'Skip' })).toHaveFocus()
  await userEvent.tab({ shift: true })
  expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus()
})

test('the home steps say what this person can do now', () => {
  const [, team, board] = homeSteps([])
  expect(team.note).toBe('Available once you have a workspace.')
  expect(board.note).toBe('Available once you have a workspace.')

  const member = homeSteps([{ workspaceId: 1, name: 'A', teams: [], capabilities: {} }])
  expect(member[1].note).toMatch(/workspace manager creates teams/)
  const manager = homeSteps([{ workspaceId: 1, name: 'A', teams: [], capabilities: { canCreateTeam: true, canCreateBoardWithNewTeam: true } }])
  expect(manager[1].note).toBeUndefined()
  expect(manager[2].note).toMatch(/move a card/)
})
