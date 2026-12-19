import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import CreateColumnModal from '../CreateColumnModal'

describe('CreateColumnModal', () => {
  test('cannot create until a type is picked', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    const onClose = vi.fn()
    render(<CreateColumnModal onSubmit={onSubmit} onClose={onClose} />)

    fireEvent.change(screen.getByLabelText('Column name'), { target: { value: 'Review' } })
    const create = screen.getByRole('button', { name: 'Create column' })
    expect(create).toBeDisabled()

    fireEvent.click(screen.getByRole('radio', { name: /In progress/ }))
    expect(create).toBeEnabled()
    fireEvent.click(create)

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Review', 'IN_PROGRESS'))
    expect(onClose).toHaveBeenCalled()
  })

  test('a suggested name also picks its type, which can still be changed', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined)
    render(<CreateColumnModal onSubmit={onSubmit} onClose={() => {}} />)

    fireEvent.click(screen.getByRole('button', { name: /^Done$/ }))
    expect(screen.getByRole('radio', { name: /Done/ })).toHaveAttribute('aria-checked', 'true')

    fireEvent.click(screen.getByRole('radio', { name: /To do/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Create column' }))
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('Done', 'TODO'))
  })
})
