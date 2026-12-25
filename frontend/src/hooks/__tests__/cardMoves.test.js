import { describe, expect, test } from 'vitest'
import { applyMove, isCardMove, putBack, replayMoves } from '../cardMoves'

const card = (cardId, position, version = 1, extra = {}) => ({
  cardId, columnId: 10, title: `Card ${cardId}`, position, version, ...extra,
})
const board = () => ({
  boardId: 1,
  columns: [
    { columnId: 10, cards: [card(100, 1000, 3), card(101, 2000)] },
    { columnId: 20, cards: [card(200, 1000, 1, { columnId: 20 }), card(201, 3000, 1, { columnId: 20 })] },
  ],
})
const move = (extra = {}) => ({
  cardId: 100, columnId: 20, position: 2000, version: 4, title: 'Moved', description: null,
  assignedTo: 7, assignedToName: 'Grace', assignedToAvatarPath: '/avatars/g', ...extra,
})
const ids = (b, columnId) => b.columns.find(c => c.columnId === columnId).cards.map(c => c.cardId)

describe('isCardMove', () => {
  test('accepts a card with its column, position and version', () => {
    expect(isCardMove(move())).toBe(true)
    expect(isCardMove(move({ position: -1000, version: 0 }))).toBe(true)
  })

  test.each([
    ['nothing', null],
    ['text', 'cards'],
    ['a list', [move()]],
    ['another message', { change: 'cards' }],
    ['no card', move({ cardId: undefined })],
    ['no column', move({ columnId: null })],
    ['no position', move({ position: null })],
    ['no version', move({ version: undefined })],
    ['a position that is not a number', move({ position: '2000' })],
  ])('refuses %s', (_, payload) => {
    expect(isCardMove(payload)).toBe(false)
  })
})

describe('applyMove', () => {
  test('puts the card in its column by position, with everything sent', () => {
    const { board: next, result } = applyMove(board(), move())

    expect(result).toBe('applied')
    expect(ids(next, 10)).toEqual([101])
    expect(ids(next, 20)).toEqual([200, 100, 201])
    expect(next.columns[1].cards[1]).toEqual(move())
  })

  test('reorders within a column', () => {
    const { board: next } = applyMove(board(), move({ columnId: 10, position: 3000 }))

    expect(ids(next, 10)).toEqual([101, 100])
  })

  test('breaks a tie on position by card id, as the server does', () => {
    const { board: next } = applyMove(board(), move({ position: 3000 }))

    expect(ids(next, 20)).toEqual([200, 100, 201])
  })

  test.each([3, 2])('ignores version %i when 3 is known', version => {
    const before = board()

    const { board: next, result } = applyMove(before, move({ version }))

    expect(result).toBe('old')
    expect(next).toBe(before)
  })

  test('applies a move that skipped versions, and says so', () => {
    const { board: next, result } = applyMove(board(), move({ version: 5 }))

    expect(result).toBe('gap')
    expect(ids(next, 20)).toContain(100)
  })

  test.each([
    ['card', move({ cardId: 999 })],
    ['column', move({ columnId: 999 })],
  ])('leaves the board alone for an unknown %s', (_, payload) => {
    const before = board()

    const { board: next, result } = applyMove(before, payload)

    expect(result).toBe('unknown')
    expect(next).toBe(before)
  })

  test('cannot judge a card with no known version', () => {
    const before = board()
    delete before.columns[0].cards[0].version

    expect(applyMove(before, move()).result).toBe('unknown')
  })

  test('does not change the board it was given', () => {
    const before = board()

    applyMove(before, move())

    expect(before).toEqual(board())
  })

  test('moves one card among ten thousand', () => {
    const big = board()
    big.columns[1].cards = Array.from({ length: 10000 }, (_, i) => card(1000 + i, i * 1000, 1, { columnId: 20 }))

    const { board: next } = applyMove(big, move({ position: 5000500 }))

    expect(next.columns[1].cards).toHaveLength(10001)
    expect(next.columns[1].cards[5001].cardId).toBe(100)
  })
})

describe('replayMoves', () => {
  test('lays newer moves over an older board and drops the rest', () => {
    const next = replayMoves(board(), [move(), move({ cardId: 101, version: 1 }), move({ cardId: 999 })])

    expect(ids(next, 10)).toEqual([101])
    expect(ids(next, 20)).toEqual([200, 100, 201])
  })
})

describe('putBack', () => {
  test('returns a shown card to the place given', () => {
    expect(ids(putBack(board(), card(100, 500, 3, { columnId: 20 })), 20)).toEqual([100, 200, 201])
  })

  test('never replaces a card shown at a higher version', () => {
    const before = board()

    expect(putBack(before, card(100, 500, 2, { columnId: 20 }))).toBe(before)
  })

  test('brings back a removed card only when asked to', () => {
    const before = board()
    const removed = card(999, 500, 1, { columnId: 20 })

    expect(putBack(before, removed)).toBe(before)
    expect(ids(putBack(before, removed, { isRemoved: true }), 20)).toEqual([999, 200, 201])
  })
})
