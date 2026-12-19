import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import CreateWorkspaceModal from '../dashboard/CreateWorkspaceModal'

describe('CreateWorkspaceModal', () => {
  test('creates with the trimmed name and closes', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()
    render(<CreateWorkspaceModal onSubmit={onSubmit} onClose={onClose} />)

    const create = screen.getByRole('button', { name: 'Create workspace' })
    expect(create).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: '  Ops  ' } })
    fireEvent.click(create)

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Ops'))
    expect(onClose).toHaveBeenCalled()
  })

  test('stays open and shows the server message on failure', async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error('Give the workspace a name'))
    const onClose = vi.fn()
    render(<CreateWorkspaceModal onSubmit={onSubmit} onClose={onClose} />)

    fireEvent.change(screen.getByLabelText('Workspace name'), { target: { value: 'Ops' } })
    fireEvent.click(screen.getByRole('button', { name: 'Create workspace' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Give the workspace a name')
    expect(onClose).not.toHaveBeenCalled()
  })
})
