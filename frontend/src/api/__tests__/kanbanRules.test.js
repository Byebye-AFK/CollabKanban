import { describe, test, expect } from 'vitest'
import {
  STATUS,
  COLUMN_TYPE,
  statusOf,
  guessColumnType,
  inProgressLimitFor,
  kanbanUsage,
  kanbanWarning,
  filterColumnsByView,
} from '../boardStatus'

const col = (columnId, type, cardCount, name = `Col ${columnId}`) => ({
  columnId,
  name,
  type,
  cards: Array.from({ length: cardCount }, (_, i) => ({ cardId: columnId * 100 + i })),
})

describe('statusOf', () => {
  test('uses the column type over its name', () => {
    expect(statusOf({ name: 'Done', type: COLUMN_TYPE.IN_PROGRESS })).toBe(STATUS.STARTED)
    expect(statusOf({ name: 'Whatever', type: COLUMN_TYPE.DONE })).toBe(STATUS.DONE)
    expect(statusOf({ name: 'Shipping', type: COLUMN_TYPE.TODO })).toBe(STATUS.TODO)
  })

  test('falls back to the name for an untyped column', () => {
    expect(statusOf({ name: 'In Progress' })).toBe(STATUS.STARTED)
  })
})

describe('guessColumnType', () => {
  test.each([
    ['Backlog', COLUMN_TYPE.TODO],
    ['Todo', COLUMN_TYPE.TODO],
    ['In Review', COLUMN_TYPE.IN_PROGRESS],
    ['Done', COLUMN_TYPE.DONE],
    ['Canceled', COLUMN_TYPE.DONE],
  ])('%s → %s', (name, type) => {
    expect(guessColumnType(name)).toBe(type)
  })
})

describe('inProgressLimitFor', () => {
  test('is half the team, rounded up', () => {
    expect(inProgressLimitFor(4)).toBe(2)
    expect(inProgressLimitFor(5)).toBe(3)
    expect(inProgressLimitFor(1)).toBe(1)
    expect(inProgressLimitFor(0)).toBe(0)
  })
})

describe('kanbanUsage', () => {
  const board = { teamSize: 4, todoLimit: 4, inProgressLimit: 2 }

  test('sums cards across every column of a type', () => {
    const usage = kanbanUsage([
      col(1, COLUMN_TYPE.TODO, 2),
      col(2, COLUMN_TYPE.TODO, 2),
      col(3, COLUMN_TYPE.IN_PROGRESS, 1),
      col(4, COLUMN_TYPE.IN_PROGRESS, 1),
      col(5, COLUMN_TYPE.DONE, 9),
      col(6, undefined, 9),
    ], board)

    expect(usage.TODO).toEqual({ count: 4, limit: 4, over: false })
    expect(usage.IN_PROGRESS).toEqual({ count: 2, limit: 2, over: false })
  })

  test('flags a type only once it exceeds its limit', () => {
    const usage = kanbanUsage([
      col(1, COLUMN_TYPE.TODO, 3),
      col(2, COLUMN_TYPE.TODO, 2),
      col(3, COLUMN_TYPE.IN_PROGRESS, 3),
    ], board)

    expect(usage.TODO.over).toBe(true)
    expect(usage.IN_PROGRESS.over).toBe(true)
  })

  test('derives limits from team size when the board omits them', () => {
    const usage = kanbanUsage([col(1, COLUMN_TYPE.IN_PROGRESS, 3)], { teamSize: 5 })
    expect(usage.TODO.limit).toBe(5)
    expect(usage.IN_PROGRESS).toEqual({ count: 3, limit: 3, over: false })
  })
})

describe('kanbanWarning', () => {
  const board = { teamSize: 4, todoLimit: 4, inProgressLimit: 2 }
  const columns = [
    col(1, COLUMN_TYPE.TODO, 1),
    col(2, COLUMN_TYPE.IN_PROGRESS, 2),
    col(3, COLUMN_TYPE.IN_PROGRESS, 1),
    col(4, COLUMN_TYPE.DONE, 10),
  ]
  const usage = kanbanUsage(columns, board)

  test('warns on every column of an over-limit type', () => {
    expect(kanbanWarning(columns[1], usage, 4)).toMatch(/3 cards across all In progress columns, limit is 2 \(team of 4\)/)
    expect(kanbanWarning(columns[2], usage, 4)).not.toBeNull()
  })

  test('stays quiet for columns within limits, Done columns and Kanban mode off', () => {
    expect(kanbanWarning(columns[0], usage, 4)).toBeNull()
    expect(kanbanWarning(columns[3], usage, 4)).toBeNull()
    expect(kanbanWarning(columns[1], null, 4)).toBeNull()
  })
})

describe('filterColumnsByView with types', () => {
  test('Active shows To do and In progress columns by type, whatever their name', () => {
    const columns = [
      { columnId: 1, name: 'Done-ish', type: COLUMN_TYPE.TODO },
      { columnId: 2, name: 'Todo', type: COLUMN_TYPE.DONE },
      { columnId: 3, name: 'Doing', type: COLUMN_TYPE.IN_PROGRESS },
    ]
    expect(filterColumnsByView(columns, 'active').map(c => c.columnId)).toEqual([1, 3])
  })
})
