import React from 'react'
import { describe, test, expect } from 'vitest'
import { render, screen } from '@testing-library/react'
import KanbanBoard from '../KanbanBoard'

const cards = (n, base) => Array.from({ length: n }, (_, i) => ({ cardId: base + i, title: `Card ${base + i}`, position: i }))

function boardWith(kanbanMode) {
  const columns = [
    { columnId: 1, name: 'Ready', type: 'TODO', position: 1, cards: cards(2, 100) },
    { columnId: 2, name: 'Doing', type: 'IN_PROGRESS', position: 2, cards: cards(2, 200) },
    { columnId: 3, name: 'Review', type: 'IN_PROGRESS', position: 3, cards: cards(1, 300) },
    { columnId: 4, name: 'Shipped', type: 'DONE', position: 4, cards: cards(5, 400) },
  ]
  return { boardId: 9, name: 'Sprint', kanbanMode, teamSize: 4, todoLimit: 4, inProgressLimit: 2, columns }
}

function renderBoard(board) {
  return render(
    <KanbanBoard board={board} columns={board.columns} createColumnOpen={false} onCreateColumnOpen={() => {}} />
  )
}

describe('KanbanBoard Kanban rules', () => {
  test('marks every In progress column when their total is over half the team', () => {
    renderBoard(boardWith(true))
    const warnings = screen.getAllByRole('img', { name: /Kanban limit exceeded/ })
    expect(warnings).toHaveLength(2)
    expect(warnings[0]).toHaveAccessibleName(/3 cards across all In progress columns, limit is 2/)
  })

  test('shows no warnings with Kanban mode off', () => {
    renderBoard(boardWith(false))
    expect(screen.queryByRole('img', { name: /Kanban limit exceeded/ })).toBeNull()
  })
})
