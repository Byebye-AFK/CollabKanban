import { describe, test, expect, beforeEach, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'

vi.mock('../../api/boardApi', () => ({
  getBoard: vi.fn(),
  createColumn: vi.fn(),
  createCard: vi.fn(),
  moveCard: vi.fn(),
  deleteCard: vi.fn(),
  deleteColumn: vi.fn(),
  updateCard: vi.fn(),
  setColumnType: vi.fn(),
  setKanbanMode: vi.fn(),
}))

vi.mock('../../api/socket', () => ({
  subscribeToBoard: vi.fn(() => vi.fn()),
  subscribeToConnection: vi.fn(() => vi.fn()),
}))

import { useBoard } from '../useBoard'
import { getBoard, moveCard as apiMoveCard, deleteCard as apiDeleteCard, updateCard } from '../../api/boardApi'
import { subscribeToBoard } from '../../api/socket'

const card = (cardId, columnId, position, version) => ({
  cardId, columnId, title: `Card ${cardId}`, position, version, assignedTo: null,
})
/** Todo holds cards 100 and 101; Doing and Done are empty. */
const fixture = () => ({
  boardId: 1,
  name: 'Sprint',
  columns: [
    { columnId: 10, position: 1, cards: [card(100, 10, 1000, 1), card(101, 10, 2000, 1)] },
    { columnId: 20, position: 2, cards: [] },
    { columnId: 30, position: 3, cards: [] },
  ],
})
const moved = (cardId, columnId, version, position = 1000) => ({ ...card(cardId, columnId, position, version) })
const conflict = () => Object.assign(new Error('stale'), { status: 409 })

const deferred = () => {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const ids = (result, columnId) =>
  result.current.board.columns.find(c => c.columnId === columnId).cards.map(c => c.cardId)
const find = (result, cardId) =>
  result.current.board.columns.flatMap(c => c.cards).find(c => c.cardId === cardId)
const layout = result => [ids(result, 10), ids(result, 20), ids(result, 30)]

const socket = () => subscribeToBoard.mock.calls[0][1]
const receive = (...messages) => act(async () => { messages.forEach(m => socket().onMessage(m)) })

async function live(onChange) {
  const { result } = renderHook(() => useBoard())
  await act(() => result.current.loadBoard(1))
  act(() => { result.current.connectBoardSocket(1, onChange) })
  getBoard.mockClear()
  return result
}

/** Starts a write without waiting for its answer. */
function start(run) {
  let pending
  act(() => { pending = run().then(() => 'saved', err => err.message) })
  return pending
}

beforeEach(() => {
  vi.resetAllMocks()
  getBoard.mockImplementation(async () => fixture())
  subscribeToBoard.mockReturnValue(vi.fn())
})

describe('a teammate moves a card', () => {
  test('it moves at once, without a refetch, and the whiteboard is told which card', async () => {
    const onChange = vi.fn()
    const result = await live(onChange)
    const message = { ...moved(100, 20, 2), title: 'Renamed', assignedTo: 7, assignedToName: 'Grace' }

    await receive(message)

    expect(layout(result)).toEqual([[101], [100], []])
    expect(find(result, 100)).toEqual(message)
    expect(getBoard).not.toHaveBeenCalled()
    expect(onChange).toHaveBeenCalledWith(1, message)
  })

  test('a repeated or late message changes nothing', async () => {
    const result = await live()

    await receive(moved(100, 30, 2), moved(100, 30, 2), moved(100, 20, 1))

    expect(layout(result)).toEqual([[101], [], [100]])
    expect(getBoard).not.toHaveBeenCalled()
  })

  test('the next move in turn needs no refetch either', async () => {
    const result = await live()

    await receive(moved(100, 20, 2), moved(100, 30, 3))

    expect(layout(result)).toEqual([[101], [], [100]])
    expect(getBoard).not.toHaveBeenCalled()
  })

  test('a skipped version applies and also refetches, silently', async () => {
    const result = await live()
    getBoard.mockReturnValue(new Promise(() => {}))

    await receive(moved(100, 20, 3))

    expect(layout(result)).toEqual([[101], [100], []])
    expect(getBoard).toHaveBeenCalledTimes(1)
    expect(result.current.loading).toBe(false)
  })

  test.each([
    ['an unknown card', moved(999, 20, 2)],
    ['an unknown column', moved(100, 999, 2)],
    ['a missing field', { cardId: 100, position: 1, version: 2 }],
    ['a malformed frame', null],
    ['another change', { change: 'cards' }],
  ])('%s refetches', async (_, message) => {
    const onChange = vi.fn()
    await live(onChange)

    await receive(message)

    expect(getBoard).toHaveBeenCalledWith(1)
  })

  test('a message that is not a card move tells the whiteboard only the board', async () => {
    const onChange = vi.fn()
    await live(onChange)

    await receive({ change: 'cards' })

    expect(onChange.mock.calls).toEqual([[1]])
  })

  test('with no board loaded yet it refetches, and the first answer does not undo it', async () => {
    const first = deferred()
    const second = deferred()
    getBoard.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { result } = renderHook(() => useBoard())
    let loading
    act(() => {
      loading = result.current.loadBoard(1)
      result.current.connectBoardSocket(1)
    })

    await receive(moved(100, 20, 2))
    await act(async () => { first.resolve(fixture()); await loading })

    expect(getBoard).toHaveBeenCalledTimes(2)
    expect(layout(result)).toEqual([[101], [100], []])
  })

  test('a reconnect still refetches', async () => {
    await live()

    await act(async () => socket().onResync())

    expect(getBoard).toHaveBeenCalledWith(1)
  })

  test('a board fetched before the move does not put the card back', async () => {
    const result = await live()
    const stale = deferred()
    getBoard.mockReturnValueOnce(stale.promise)
    await receive({ change: 'cards' })

    await receive(moved(100, 20, 2))
    await act(async () => stale.resolve(fixture()))

    expect(layout(result)).toEqual([[101], [100], []])
    // Constant traffic must not keep a refetch from ever landing.
    expect(getBoard).toHaveBeenCalledTimes(1)
  })

  test('a newer board than the move wins over it', async () => {
    const result = await live()
    await receive(moved(100, 20, 2))
    const newer = fixture()
    const [gone] = newer.columns[0].cards.splice(0, 1)
    newer.columns[2].cards.push({ ...gone, columnId: 30, version: 3 })
    getBoard.mockResolvedValue(newer)

    await receive({ change: 'cards' })

    expect(layout(result)).toEqual([[101], [], [100]])
  })

  test('moves of one board are not laid over another', async () => {
    const result = await live()
    await receive(moved(100, 20, 2))
    getBoard.mockResolvedValue({ ...fixture(), boardId: 2 })

    await act(() => result.current.loadBoard(2))

    expect(layout(result)).toEqual([[100, 101], [], []])
  })
})

describe('while our own write is in flight', () => {
  test('our echo arriving before the answer is applied once', async () => {
    const result = await live()
    const answer = deferred()
    apiMoveCard.mockReturnValue(answer.promise)
    const pending = start(() => result.current.moveCard(100, 10, 20, 0))

    await receive(moved(100, 20, 2))
    await act(async () => { answer.resolve(moved(100, 20, 2)); await pending })
    await receive(moved(100, 20, 2))

    expect(layout(result)).toEqual([[101], [100], []])
    expect(find(result, 100).version).toBe(2)
    expect(getBoard).not.toHaveBeenCalled()
  })

  test('a late answer does not lower the version a newer move brought', async () => {
    const result = await live()
    const answer = deferred()
    apiMoveCard.mockReturnValue(answer.promise)
    const pending = start(() => result.current.moveCard(100, 10, 20, 0))

    await receive(moved(100, 20, 2), moved(100, 30, 3))
    await act(async () => { answer.resolve(moved(100, 20, 2)); await pending })

    expect(layout(result)).toEqual([[101], [], [100]])
    expect(find(result, 100).version).toBe(3)
  })

  test('refused because a teammate got there first: their place stands', async () => {
    const result = await live()
    const answer = deferred()
    apiMoveCard.mockReturnValue(answer.promise)
    const pending = start(() => result.current.moveCard(100, 10, 20, 0))

    await receive(moved(100, 30, 2))
    expect(layout(result)).toEqual([[101], [], [100]])
    getBoard.mockReturnValue(new Promise(() => {}))
    await act(async () => { answer.reject(conflict()); await pending })

    // Before the reload has answered.
    expect(layout(result)).toEqual([[101], [], [100]])
    expect(getBoard).toHaveBeenCalledWith(1)
  })

  test("a teammate's move of another card survives our failed one", async () => {
    const result = await live()
    const answer = deferred()
    apiMoveCard.mockReturnValue(answer.promise)
    const pending = start(() => result.current.moveCard(100, 10, 20, 0))

    await receive(moved(101, 30, 2))
    expect(layout(result)).toEqual([[], [100], [101]])
    getBoard.mockRejectedValue(new Error('offline'))
    await act(async () => { answer.reject(new Error('offline')); await pending })

    expect(layout(result)).toEqual([[100], [], [101]])
  })

  test('a card we are deleting comes back where a teammate put it', async () => {
    const result = await live()
    const answer = deferred()
    apiDeleteCard.mockReturnValue(answer.promise)
    const pending = start(() => result.current.deleteCard(100, 10))

    await receive(moved(100, 30, 2))
    expect(layout(result)).toEqual([[101], [], []])
    getBoard.mockRejectedValue(new Error('offline'))
    await act(async () => { answer.reject(new Error('offline')); await pending })

    expect(layout(result)).toEqual([[101], [], [100]])
  })

  test('both moves stand when ours succeeds', async () => {
    const result = await live()
    const answer = deferred()
    apiMoveCard.mockReturnValue(answer.promise)
    const pending = start(() => result.current.moveCard(100, 10, 20, 0))

    await receive(moved(101, 30, 2))
    await act(async () => { answer.resolve(moved(100, 20, 2)); await pending })

    expect(layout(result)).toEqual([[], [100], [101]])
    expect(find(result, 100)).toMatchObject({ columnId: 20, version: 2 })
    expect(getBoard).not.toHaveBeenCalled()
  })

  test('a late edit answer does not undo a newer move', async () => {
    const result = await live()
    const answer = deferred()
    updateCard.mockReturnValue(answer.promise)
    const pending = start(() => result.current.editCard(100, { title: 'Edited', version: 1 }))
    getBoard.mockReturnValue(new Promise(() => {}))

    await receive(moved(100, 30, 3))
    await act(async () => { answer.resolve({ ...card(100, 10, 1000, 2), title: 'Edited' }); await pending })

    expect(find(result, 100)).toMatchObject({ columnId: 30, version: 3 })
  })
})
