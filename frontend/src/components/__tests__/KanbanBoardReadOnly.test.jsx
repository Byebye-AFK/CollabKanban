import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import KanbanBoard from '../KanbanBoard'

const board = {
  boardId: 9,
  name: 'Sprint',
  columns: [
    { columnId: 1, name: 'Ready', type: 'TODO', position: 1, cards: [{ cardId: 100, title: 'Write docs', position: 0 }] },
    { columnId: 2, name: 'Empty', type: 'TODO', position: 2, cards: [] },
  ],
}

const renderBoard = (props = {}, b = board) => render(
  <KanbanBoard board={b} columns={b.columns} createColumnOpen={false} onCreateColumnOpen={() => {}} {...props} />,
)

describe('KanbanBoard readOnly', () => {
  test('offers no add card, delete card or add column controls', () => {
    renderBoard({ readOnly: true })

    expect(screen.queryByRole('button', { name: /Add card to/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete card' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add a card' })).not.toBeInTheDocument()
  })

  test('cards cannot be dragged', () => {
    const { container } = renderBoard({ readOnly: true })

    expect(container.querySelector('.brd-card')).toHaveAttribute('draggable', 'false')
  })

  test('the column menu offers hiding only, never type or delete', async () => {
    renderBoard({ readOnly: true })

    await userEvent.click(screen.getByRole('button', { name: 'Column options for Ready' }))

    expect(screen.getByRole('menuitem', { name: /Hide column/ })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /Delete column/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitemradio')).not.toBeInTheDocument()
  })

  test('an empty board has no create-first-column button', () => {
    renderBoard({ readOnly: true }, { ...board, columns: [] })

    expect(screen.getByText('This board is empty')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Create first column/ })).not.toBeInTheDocument()
  })

  test('ignores a drop, so a stray drag cannot move a card', () => {
    const onMoveCard = vi.fn()
    renderBoard({ readOnly: true, onMoveCard })
    const slot = document.querySelector('.brd-slot')
    const data = JSON.stringify({ cardId: 100, sourceColumnId: 1 })

    slot.dispatchEvent(Object.assign(new Event('drop', { bubbles: true }), { dataTransfer: { getData: () => data } }))

    expect(onMoveCard).not.toHaveBeenCalled()
  })

  test('does not accept dragover, so the browser shows no drop target', () => {
    renderBoard({ readOnly: true })
    const slot = document.querySelector('.brd-slot')
    const event = new Event('dragover', { bubbles: true, cancelable: true })

    slot.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
  })

  test('still offers everything when not read-only', () => {
    const { container } = renderBoard()

    expect(screen.getByRole('button', { name: 'Add card to Ready' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete card' })).toBeInTheDocument()
    expect(container.querySelector('.brd-card')).toHaveAttribute('draggable', 'true')
  })
})
