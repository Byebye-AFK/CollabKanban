import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import DeleteTeamModal from '../DeleteTeamModal'

const team = { id: 3, name: 'Design Team', workspaceName: 'Product Core' }
const button = () => screen.getByRole('button', { name: 'Delete team' })
const field = () => screen.getByLabelText(/Type Design Team to confirm/)

describe('DeleteTeamModal', () => {
  test('stays disabled until the exact name is typed', async () => {
    render(<DeleteTeamModal team={team} onConfirm={vi.fn()} onClose={vi.fn()} />)

    expect(button()).toBeDisabled()
    await userEvent.type(field(), 'design team')
    expect(button()).toBeDisabled()
    await userEvent.clear(field())
    await userEvent.type(field(), 'Design Team')
    expect(button()).toBeEnabled()
  })

  test('focuses the name field on open', () => {
    render(<DeleteTeamModal team={team} onConfirm={vi.fn()} onClose={vi.fn()} />)

    expect(field()).toHaveFocus()
  })

  test('confirms then closes', async () => {
    const onConfirm = vi.fn().mockResolvedValue({})
    const onClose = vi.fn()
    render(<DeleteTeamModal team={team} onConfirm={onConfirm} onClose={onClose} />)

    await userEvent.type(field(), 'Design Team')
    await userEvent.click(button())

    expect(onConfirm).toHaveBeenCalledTimes(1)
    expect(onClose).toHaveBeenCalled()
  })

  test('shows a rejection inline and stays open', async () => {
    const onClose = vi.fn()
    render(<DeleteTeamModal team={team} onConfirm={vi.fn().mockRejectedValue(new Error('Type the team name to confirm'))} onClose={onClose} />)

    await userEvent.type(field(), 'Design Team')
    await userEvent.click(button())

    expect(await screen.findByRole('alert')).toHaveTextContent('Type the team name to confirm')
    expect(onClose).not.toHaveBeenCalled()
  })

  test('cannot be dismissed mid-request and submits only once', async () => {
    let finish
    const onConfirm = vi.fn(() => new Promise(r => { finish = r }))
    const onClose = vi.fn()
    render(<DeleteTeamModal team={team} onConfirm={onConfirm} onClose={onClose} />)

    await userEvent.type(field(), 'Design Team{Enter}')
    fireEvent.keyDown(window, { key: 'Escape' })
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    fireEvent.submit(field().closest('form'))
    expect(onClose).not.toHaveBeenCalled()
    expect(onConfirm).toHaveBeenCalledTimes(1)

    await act(async () => { finish({}) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
