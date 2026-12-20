import React, { useState } from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Modal from '../Modal'

describe('Modal', () => {
  test('Escape closes only the topmost of stacked dialogs', () => {
    const outer = vi.fn()
    const inner = vi.fn()
    render(
      <>
        <Modal title="Outer" onClose={outer}>a</Modal>
        <Modal title="Inner" onClose={inner}>b</Modal>
      </>,
    )

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(inner).toHaveBeenCalledTimes(1)
    expect(outer).not.toHaveBeenCalled()
  })

  test('once the top dialog is gone, Escape reaches the one below', () => {
    const outer = vi.fn()
    const { rerender } = render(
      <>
        <Modal title="Outer" onClose={outer}>a</Modal>
        <Modal title="Inner" onClose={() => {}}>b</Modal>
      </>,
    )
    rerender(<Modal title="Outer" onClose={outer}>a</Modal>)

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(outer).toHaveBeenCalledTimes(1)
  })

  test('ignores Escape, the close button and the backdrop while busy', async () => {
    const onClose = vi.fn()
    render(<Modal title="Saving" onClose={onClose} busy>a</Modal>)

    fireEvent.keyDown(window, { key: 'Escape' })
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    fireEvent.mouseDown(screen.getByRole('dialog').parentElement)

    expect(onClose).not.toHaveBeenCalled()
  })

  test('closes normally when not busy', async () => {
    const onClose = vi.fn()
    render(<Modal title="T" onClose={onClose}>a</Modal>)

    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    fireEvent.keyDown(window, { key: 'Escape' })

    expect(onClose).toHaveBeenCalledTimes(2)
  })

  test('focuses the first focusable element and restores focus to the opener', async () => {
    function Host() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button onClick={() => setOpen(true)}>Open</button>
          {open && <Modal title="T" onClose={() => setOpen(false)}>text</Modal>}
        </>
      )
    }
    render(<Host />)
    const opener = screen.getByRole('button', { name: 'Open' })
    await userEvent.click(opener)

    expect(screen.getByRole('button', { name: 'Close dialog' })).toHaveFocus()

    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    expect(opener).toHaveFocus()
  })

  test('does not steal focus from a field a child already focused', () => {
    function Field() {
      const ref = React.useRef(null)
      React.useEffect(() => { ref.current.focus() }, [])
      return <input ref={ref} aria-label="name" />
    }
    render(<Modal title="T" onClose={() => {}}><Field /></Modal>)

    expect(screen.getByLabelText('name')).toHaveFocus()
  })
})
