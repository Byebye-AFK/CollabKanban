import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import KanbanBoard from '../KanbanBoard'

const docs = (version) => ({ cardId: 100, title: 'Docs', position: 1000, version })
const board = (at, version = 1) => ({
  boardId: 9,
  name: 'Sprint',
  columns: [1, 2, 3].map(columnId => ({
    columnId, name: `Column ${columnId}`, type: 'TODO', position: columnId,
    cards: columnId === at ? [docs(version)] : [],
  })),
})

const transfer = () => {
  const data = {}
  return { setData: (k, v) => { data[k] = v }, getData: k => data[k] }
}

const view = (shown, onMoveCard, hidden = []) => (
  <KanbanBoard
    board={shown}
    columns={shown.columns.filter(c => !hidden.includes(c.columnId))}
    hiddenColumns={shown.columns.filter(c => hidden.includes(c.columnId))}
    onMoveCard={onMoveCard}
    createColumnOpen={false}
    onCreateColumnOpen={() => {}}
  />
)

const column = name => screen.getByRole('region', { name })
const cardTitle = () => screen.getByText('Docs').closest('[draggable="true"]')

describe('dragging a card that changes under the pointer', () => {
  test.each([
    ['a column', [], () => column('Column 3').querySelector('.brd-cards')],
    ['a hidden column', [3], () => screen.getByRole('listitem', { name: /Column 3/ })],
  ])('a drop on %s sends the version the drag began with', (_, hidden, target) => {
    const onMoveCard = vi.fn()
    const dataTransfer = transfer()
    const { rerender } = render(view(board(1), onMoveCard, hidden))
    fireEvent.dragStart(cardTitle(), { dataTransfer })

    rerender(view(board(2, 2), onMoveCard, hidden))
    fireEvent.drop(target(), { dataTransfer })

    expect(onMoveCard).toHaveBeenCalledWith(100, 1, 3, 0, 1)
  })

  test('a drop back on the starting column is still sent once the card has left it', () => {
    const onMoveCard = vi.fn()
    const dataTransfer = transfer()
    const { rerender } = render(view(board(1), onMoveCard))
    fireEvent.dragStart(cardTitle(), { dataTransfer })

    rerender(view(board(2, 2), onMoveCard))
    fireEvent.drop(column('Column 1').querySelector('.brd-cards'), { dataTransfer })

    expect(onMoveCard).toHaveBeenCalledWith(100, 1, 1, 0, 1)
  })
})

describe('a cancelled drag of a card that moved meanwhile', () => {
  const inDragMode = () => document.querySelectorAll('.is-dragging-any').length

  test.each([
    ['the card picked up, though it has left the page', source => source],
    ['anything else on the page', () => document.body],
  ])('ends drag mode when dragend comes from %s', (_, from) => {
    const dataTransfer = transfer()
    const { rerender } = render(view(board(1), vi.fn()))
    const source = cardTitle()
    fireEvent.dragStart(source, { dataTransfer })
    rerender(view(board(2, 2), vi.fn()))
    expect(inDragMode()).toBeGreaterThan(0)

    fireEvent.dragEnd(from(source))

    expect(inDragMode()).toBe(0)
  })

  test('ends drag mode at the next press when no dragend arrives', () => {
    const { rerender } = render(view(board(1), vi.fn()))
    fireEvent.dragStart(cardTitle(), { dataTransfer: transfer() })
    rerender(view(board(2, 2), vi.fn()))

    fireEvent.pointerDown(document.body)

    expect(inDragMode()).toBe(0)
  })
})
