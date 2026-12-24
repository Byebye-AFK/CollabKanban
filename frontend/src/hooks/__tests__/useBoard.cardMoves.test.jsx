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

/** The version every move was sent with, in the order sent. */
const sentVersions = () => apiMoveCard.mock.calls.map(call => call[3])
/** What the server answers, and broadcasts, for the nth move sent. */
const savedAs = (n, version) => {
  const [cardId, columnId, position] = apiMoveCard.mock.calls[n]
  return { ...card(cardId, columnId, position, version) }
}

describe('a teammate moves the card being dragged', () => {
  test('the drop sends the version the drag began with, and a refusal shows their place', async () => {
    const result = await live()
    const answer = deferred()
    apiMoveCard.mockReturnValue(answer.promise)
    await receive(moved(100, 20, 2))

    // The drag began on version 1 in column 10.
    const pending = start(() => result.current.moveCard(100, 10, 30, 0, 1))

    expect(sentVersions()).toEqual([1])
    expect(layout(result)).toEqual([[101], [], [100]])
    getBoard.mockReturnValue(new Promise(() => {}))
    await act(async () => { answer.reject(conflict()); await pending })

    expect(await pending).toBe('stale')
    expect(layout(result)).toEqual([[101], [100], []])
    expect(find(result, 100).version).toBe(2)
    expect(getBoard).toHaveBeenCalledWith(1)
  })

  test('the card is never lost when the column dropped on has gone', async () => {
    const result = await live()
    apiMoveCard.mockReturnValue(new Promise(() => {}))

    start(() => result.current.moveCard(100, 10, 999, 0, 1))

    expect(layout(result)).toEqual([[100, 101], [], []])
  })

  test.each([
    ['the answer first', ['answer', 'echo']],
    ['the echo first', ['echo', 'answer']],
  ])('the whole saved card is shown, %s', async (_, order) => {
    const result = await live()
    const answer = deferred()
    apiMoveCard.mockReturnValue(answer.promise)
    const pending = start(() => result.current.moveCard(100, 10, 30, 0, 1))
    await receive(moved(100, 20, 2))
    const saved = { ...moved(100, 30, 3), title: 'As saved' }

    for (const step of order) {
      if (step === 'echo') await receive(saved)
      else await act(async () => { answer.resolve(saved); await pending })
    }

    expect(layout(result)).toEqual([[101], [], [100]])
    expect(find(result, 100)).toEqual(saved)
  })
})

describe('dragging a card again before the first move is answered', () => {
  async function twice(onChange) {
    const result = await live(onChange)
    const first = deferred()
    const second = deferred()
    apiMoveCard.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const one = start(() => result.current.moveCard(100, 10, 20, 0, 1))
    const two = start(() => result.current.moveCard(100, 20, 30, 0, 1))
    return { result, first, second, one, two }
  }

  test('the second waits, then goes with the version of the first answer', async () => {
    const { result, first, second, two } = await twice()
    expect(sentVersions()).toEqual([1])
    expect(layout(result)).toEqual([[101], [], [100]])

    await act(async () => first.resolve(savedAs(0, 2)))

    expect(sentVersions()).toEqual([1, 2])
    expect(layout(result)).toEqual([[101], [], [100]])
    await act(async () => { second.resolve(savedAs(1, 3)); await two })
    expect(layout(result)).toEqual([[101], [], [100]])
    expect(find(result, 100).version).toBe(3)
    expect(getBoard).not.toHaveBeenCalled()
  })

  test.each([
    ['before', true],
    ['after', false],
  ])('the echo of the first, %s its answer, does not undo the second', async (_, isEarly) => {
    const { result, first, second, two } = await twice()
    const echo = savedAs(0, 2)

    if (isEarly) await receive(echo)
    expect(layout(result)).toEqual([[101], [], [100]])
    await act(async () => first.resolve(echo))
    if (!isEarly) await receive(echo)

    expect(layout(result)).toEqual([[101], [], [100]])
    await act(async () => { second.resolve(savedAs(1, 3)); await two })
    await receive(savedAs(1, 3))
    expect(layout(result)).toEqual([[101], [], [100]])
    expect(getBoard).not.toHaveBeenCalled()
  })

  test('a drag begun before our answer and dropped after it is not refused', async () => {
    const result = await live()
    apiMoveCard.mockImplementation(async (cardId, columnId, position, version) =>
      card(cardId, columnId, position, version + 1))
    await act(() => result.current.moveCard(100, 10, 20, 0, 1))

    await act(() => result.current.moveCard(100, 20, 30, 0, 1))

    expect(sentVersions()).toEqual([1, 2])
  })

  test('when the first is refused the second is never sent and the card goes back', async () => {
    const { result, first, one, two } = await twice()
    getBoard.mockRejectedValue(new Error('offline'))

    await act(async () => { first.reject(conflict()); await one; await two })

    expect(apiMoveCard).toHaveBeenCalledTimes(1)
    expect([await one, await two]).toEqual(['stale', 'stale'])
    expect(layout(result)).toEqual([[100, 101], [], []])
    expect(getBoard).toHaveBeenCalled()
  })

  test('when the second is refused the card goes back to where the first put it', async () => {
    const { result, first, second, two } = await twice()
    getBoard.mockRejectedValue(new Error('offline'))
    await act(async () => first.resolve(savedAs(0, 2)))

    await act(async () => { second.reject(conflict()); await two })

    expect(layout(result)).toEqual([[101], [100], []])
  })

  test('a teammate between the two still refuses the second', async () => {
    const { result, first, second, two } = await twice()
    await receive(moved(100, 10, 3, 500))
    await act(async () => first.resolve(savedAs(0, 2)))
    expect(sentVersions()).toEqual([1, 2])
    getBoard.mockRejectedValue(new Error('offline'))

    await act(async () => { second.reject(conflict()); await two })

    expect(layout(result)).toEqual([[100, 101], [], []])
    expect(find(result, 100)).toMatchObject({ position: 500, version: 3 })
  })

  test('a refusal reloads the board once', async () => {
    const result = await live()
    apiMoveCard.mockRejectedValue(conflict())

    await act(async () => { await result.current.moveCard(100, 10, 20, 0, 1).catch(() => {}) })

    expect(getBoard).toHaveBeenCalledTimes(1)
  })

  test('a later drag starts a new queue', async () => {
    const { result, first, one, two } = await twice()
    await act(async () => { first.reject(conflict()); await one; await two })
    apiMoveCard.mockReset().mockResolvedValue(moved(100, 20, 2))

    await act(() => result.current.moveCard(100, 10, 20, 0, 1))

    expect(apiMoveCard).toHaveBeenCalledTimes(1)
    expect(layout(result)).toEqual([[101], [100], []])
  })
})

describe('a silent refetch that failed', () => {
  async function failed() {
    const result = await live()
    getBoard.mockRejectedValueOnce(new Error('offline'))
    await receive({ change: 'cards' })
    getBoard.mockClear()
    return result
  }

  test.each([
    ['a card move', moved(100, 20, 2)],
    ['a repeated move', moved(100, 10, 1)],
  ])('is made up on the next message, even %s', async (_, message) => {
    await failed()

    await receive(message)

    expect(getBoard).toHaveBeenCalledTimes(1)
  })

  test('is owed only until one succeeds', async () => {
    await failed()
    await receive(moved(100, 20, 2))
    getBoard.mockClear()

    await receive(moved(101, 30, 2))

    expect(getBoard).not.toHaveBeenCalled()
  })
})
