import { describe, test, expect, beforeEach, afterEach, vi } from 'vitest'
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

import { useBoard, MOVE_TIMEOUT_MS } from '../useBoard'
import * as api from '../../api/boardApi'
import { subscribeToBoard } from '../../api/socket'

const card = (cardId, columnId, position, version, title = `Card ${cardId}`) => ({
  cardId, columnId, title, position, version,
})
/** Column 10 holds cards 100 and 101; 20 and 30 are empty. */
const fixture = (boardId = 1) => ({
  boardId,
  name: 'Sprint',
  columns: [
    { columnId: 10, position: 1, cards: [card(100, 10, 1000, 1), card(101, 10, 2000, 1)] },
    { columnId: 20, position: 2, cards: [] },
    { columnId: 30, position: 3, cards: [] },
  ],
})
/** The fixture as the server would list it with card 100 somewhere else. */
const serverWith = (moved) => {
  const data = fixture()
  data.columns[0].cards.shift()
  data.columns.find(c => c.columnId === moved.columnId).cards.push(moved)
  return data
}
const refused = (message = 'stale') => Object.assign(new Error(message), { status: 409 })
const deferred = () => {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const layout = result => result.current.board.columns.map(c => [c.columnId, c.cards.map(x => x.cardId)])
const find = (result, cardId) =>
  result.current.board.columns.flatMap(c => c.cards).find(c => c.cardId === cardId)
const receive = message => act(async () => { subscribeToBoard.mock.calls.at(-1)[1].onMessage(message) })
const offline = () => api.getBoard.mockRejectedValue(new Error('offline'))

async function live() {
  const hook = renderHook(() => useBoard())
  await act(() => hook.result.current.loadBoard(1))
  act(() => { hook.result.current.connectBoardSocket(1) })
  api.getBoard.mockClear()
  return hook
}

function start(run) {
  let pending
  act(() => { pending = run().then(() => 'saved', err => err.message) })
  return pending
}
const settle = step => act(async () => { step() })

/** Card 100 dragged 10 to 20 and on to 30; neither request answered. */
async function twoDrops() {
  const hook = await live()
  const { result } = hook
  const first = deferred()
  const second = deferred()
  api.moveCard.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  const one = start(() => result.current.moveCard(100, 10, 20, 0, 1))
  const two = start(() => result.current.moveCard(100, 20, 30, 0, 1))
  return { ...hook, first, second, one, two }
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.setItem('jwt_token', 'mine')
  api.getBoard.mockImplementation(async id => fixture(id))
  subscribeToBoard.mockReturnValue(vi.fn())
})

afterEach(() => {
  vi.useRealTimers()
  localStorage.clear()
})

describe('deleting a column while moves are pending', () => {
  test('the column goes at once, but the request waits for every move', async () => {
    const { result, first, second, two } = await twoDrops()
    api.deleteColumn.mockResolvedValue(null)

    const gone = start(() => result.current.deleteColumn(20))

    expect(layout(result).map(([id]) => id)).toEqual([10, 30])
    await settle(() => first.resolve(card(100, 20, 1000, 2)))
    expect(api.deleteColumn).not.toHaveBeenCalled()
    await act(async () => { second.resolve(card(100, 30, 1000, 3)); await two })

    expect(await gone).toBe('saved')
    expect(api.deleteColumn).toHaveBeenCalledWith(20)
  })

  test('a single move out of it in flight is waited for too', async () => {
    const { result } = await live()
    const move = deferred()
    api.moveCard.mockReturnValue(move.promise)
    start(() => result.current.moveCard(100, 10, 20, 0, 1))

    start(() => result.current.deleteColumn(10))

    expect(api.deleteColumn).not.toHaveBeenCalled()
    await settle(() => move.resolve(card(100, 20, 1000, 2)))
    expect(api.deleteColumn).toHaveBeenCalledWith(10)
  })

  test.each([
    ['still has the card', card(100, 10, 1000, 1)],
    ['was given the card by a teammate', card(100, 10, 5, 2)],
  ])('is called off when a move is refused and the column %s', async (_, truth) => {
    const { result } = await live()
    const move = deferred()
    api.moveCard.mockReturnValue(move.promise)
    start(() => result.current.moveCard(100, 10, 20, 0, 1))
    const gone = start(() => result.current.deleteColumn(10))
    api.getBoard.mockResolvedValue(serverWith(truth))

    await settle(() => move.reject(refused()))

    expect(await gone).toMatch(/not deleted/)
    expect(api.deleteColumn).not.toHaveBeenCalled()
    expect(layout(result)).toEqual([[10, [100, 101]], [20, []], [30, []]])
    expect(find(result, 100)).toMatchObject({ position: truth.position, version: truth.version })
  })

  test('is called off when the second move fails and the first had put the card there', async () => {
    const { result, first, second } = await twoDrops()
    const gone = start(() => result.current.deleteColumn(20))
    api.getBoard.mockResolvedValue(serverWith(card(100, 20, 1000, 2)))
    await settle(() => first.resolve(card(100, 20, 1000, 2)))

    await settle(() => second.reject(refused()))

    expect(await gone).toMatch(/not deleted/)
    expect(api.deleteColumn).not.toHaveBeenCalled()
    expect(layout(result)).toEqual([[10, [101]], [20, [100]], [30, []]])
  })

  test('is called off when the board cannot be checked after a refusal', async () => {
    const { result } = await live()
    const move = deferred()
    api.moveCard.mockReturnValue(move.promise)
    start(() => result.current.moveCard(100, 10, 20, 0, 1))
    const gone = start(() => result.current.deleteColumn(10))
    offline()

    await settle(() => move.reject(refused()))

    expect(await gone).toMatch(/not deleted/)
    expect(api.deleteColumn).not.toHaveBeenCalled()
    // Back where the server last had it, not where it was dropped.
    expect(layout(result)).toEqual([[10, [100, 101]], [20, []], [30, []]])
  })

  test('is called off when a move got no answer, since it may still arrive', async () => {
    const { result } = await live()
    const move = deferred()
    api.moveCard.mockReturnValue(move.promise)
    start(() => result.current.moveCard(100, 10, 20, 0, 1))
    // The server still lists the card in column 10, not in the one to delete.
    const gone = start(() => result.current.deleteColumn(20))

    await settle(() => move.reject(new Error('timed out')))

    expect(await gone).toMatch(/not deleted/)
    expect(api.deleteColumn).not.toHaveBeenCalled()
    expect(layout(result)).toEqual([[10, [100, 101]], [20, []], [30, []]])
  })

  test('goes ahead when the refused card turns out to be elsewhere', async () => {
    const { result } = await live()
    const move = deferred()
    api.moveCard.mockReturnValue(move.promise)
    start(() => result.current.moveCard(100, 10, 20, 0, 1))
    start(() => result.current.deleteColumn(20))
    api.getBoard.mockResolvedValue(serverWith(card(100, 30, 5, 2)))

    await settle(() => move.reject(refused()))

    expect(api.deleteColumn).toHaveBeenCalledWith(20)
  })

  test('waits for moves made before the board was left and opened again', async () => {
    const before = await live()
    api.moveCard.mockReturnValue(new Promise(() => {}))
    start(() => before.result.current.moveCard(100, 10, 20, 0, 1))
    before.unmount()
    const { result } = await live()

    start(() => result.current.deleteColumn(10))

    expect(api.deleteColumn).not.toHaveBeenCalled()
  })
})

describe('deleting a card while its move is pending', () => {
  test('waits for the move', async () => {
    const { result } = await live()
    const move = deferred()
    api.moveCard.mockReturnValue(move.promise)
    start(() => result.current.moveCard(100, 10, 20, 0, 1))

    start(() => result.current.deleteCard(100, 20))

    expect(api.deleteCard).not.toHaveBeenCalled()
    await settle(() => move.resolve(card(100, 20, 1000, 2)))
    expect(api.deleteCard).toHaveBeenCalledWith(100)
  })

  test('a refused move calls it off and the card returns to its real place', async () => {
    const { result } = await live()
    const move = deferred()
    api.moveCard.mockReturnValue(move.promise)
    start(() => result.current.moveCard(100, 10, 20, 0, 1))
    const gone = start(() => result.current.deleteCard(100, 20))
    offline()

    await settle(() => move.reject(refused()))

    expect(await gone).toBe('stale')
    expect(api.deleteCard).not.toHaveBeenCalled()
    expect(layout(result)).toEqual([[10, [100, 101]], [20, []], [30, []]])
  })
})

describe('editing a card with moves pending', () => {
  test('the edit waits its turn and every version chains', async () => {
    const { result, first, second, two } = await twoDrops()
    api.updateCard.mockResolvedValue(card(100, 30, 1000, 4, 'Edited'))
    const edit = start(() => result.current.editCard(100, { title: 'Edited', version: 1 }))
    expect(api.updateCard).not.toHaveBeenCalled()

    await settle(() => first.resolve(card(100, 20, 1000, 2)))
    await act(async () => { second.resolve(card(100, 30, 1000, 3)); await two; await edit })

    expect(api.updateCard).toHaveBeenCalledWith(100, { title: 'Edited', version: 3 })
    expect(find(result, 100)).toMatchObject({ columnId: 30, version: 4, title: 'Edited' })
  })

  test('a move made during an edit goes after it, and stays where it was dropped', async () => {
    const { result } = await live()
    const saving = deferred()
    api.updateCard.mockReturnValue(saving.promise)
    api.moveCard.mockReturnValue(new Promise(() => {}))
    start(() => result.current.editCard(100, { title: 'Edited', version: 1 }))
    start(() => result.current.moveCard(100, 10, 30, 0, 1))
    expect(api.moveCard).not.toHaveBeenCalled()

    await settle(() => saving.resolve(card(100, 10, 1000, 2, 'Edited')))

    expect(api.moveCard.mock.calls[0][3]).toBe(2)
    expect(layout(result)[2]).toEqual([30, [100]])
    expect(find(result, 100)).toMatchObject({ columnId: 30, title: 'Edited' })
  })

  test('a failed edit does not drop the move behind it', async () => {
    const { result } = await live()
    const saving = deferred()
    api.updateCard.mockReturnValue(saving.promise)
    api.moveCard.mockReturnValue(new Promise(() => {}))
    start(() => result.current.editCard(100, { assignedTo: 9, version: 1 }))
    start(() => result.current.moveCard(100, 10, 30, 0, 1))

    await settle(() => saving.reject(new Error('cannot assign')))

    expect(api.moveCard).toHaveBeenCalledTimes(1)
  })

  test('a change by someone else still conflicts, with the version the form opened with', async () => {
    const { result } = await live()
    api.moveCard.mockResolvedValue(card(100, 20, 1000, 3))
    await receive(card(100, 10, 1000, 2))
    await act(() => result.current.moveCard(100, 10, 20, 0, 2))
    api.updateCard.mockRejectedValue(refused())

    await act(async () => {
      await expect(result.current.editCard(100, { title: 'Mine', version: 1 })).rejects.toThrow('stale')
    })

    expect(api.updateCard).toHaveBeenCalledWith(100, { title: 'Mine', version: 1 })
    expect(api.getBoard).toHaveBeenCalled()
  })

  test('a saved edit is remembered: a later refused move cannot undo it', async () => {
    const { result } = await live()
    api.updateCard.mockResolvedValue(card(100, 10, 1000, 2, 'Edited'))
    await act(() => result.current.editCard(100, { title: 'Edited', version: 1 }))
    api.moveCard.mockRejectedValue(refused())
    offline()

    await act(async () => { await result.current.moveCard(100, 10, 20, 0, 1).catch(() => {}) })

    expect(find(result, 100)).toMatchObject({ columnId: 10, version: 2, title: 'Edited' })
  })
})

describe('a refused move and newer server data', () => {
  test('leaves a card shown at a higher version alone', async () => {
    const { result } = await live()
    const move = deferred()
    api.moveCard.mockReturnValue(move.promise)
    const pending = start(() => result.current.moveCard(100, 10, 20, 0, 1))
    await act(() => result.current.loadBoard(2))
    api.getBoard.mockResolvedValueOnce(serverWith(card(100, 30, 1000, 4, 'Theirs')))
    await act(() => result.current.loadBoard(1))
    offline()

    await act(async () => { move.reject(refused()); await pending })

    expect(find(result, 100)).toMatchObject({ columnId: 30, version: 4, title: 'Theirs' })
  })
})

describe('signing out with moves pending', () => {
  test.each([
    ['signed out', () => localStorage.removeItem('jwt_token')],
    ['someone else signed in', () => localStorage.setItem('jwt_token', 'theirs')],
  ])('nothing queued is sent once %s', async (_, leave) => {
    const { result, unmount, first, two } = await twoDrops()
    start(() => result.current.deleteColumn(20))
    leave()
    unmount()

    await act(async () => { first.resolve(card(100, 20, 1000, 2)); await two })

    expect(api.moveCard).toHaveBeenCalledTimes(1)
    expect(api.deleteColumn).not.toHaveBeenCalled()
  })

  test("the next person's move does not wait behind the last one's", async () => {
    const before = await live()
    api.moveCard.mockReturnValue(new Promise(() => {}))
    start(() => before.result.current.moveCard(100, 10, 20, 0, 1))
    before.unmount()
    localStorage.setItem('jwt_token', 'theirs')
    const { result } = await live()

    start(() => result.current.moveCard(100, 10, 30, 0, 1))

    expect(api.moveCard).toHaveBeenCalledTimes(2)
  })
})

describe('leaving the page with moves pending', () => {
  const isWarned = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))

  test('warns only until the last one is answered', async () => {
    expect(isWarned()).toBe(false)
    const { first, second, two } = await twoDrops()
    expect(isWarned()).toBe(true)

    await settle(() => first.resolve(card(100, 20, 1000, 2)))
    expect(isWarned()).toBe(true)
    await act(async () => { second.resolve(card(100, 30, 1000, 3)); await two })

    expect(isWarned()).toBe(false)
  })

  test('stops warning after a refusal', async () => {
    const { first, two } = await twoDrops()

    await act(async () => { first.reject(refused()); await two })

    expect(isWarned()).toBe(false)
  })
})

describe('a move that is never answered', () => {
  test('is given up: aborted, undone, reloaded, and the queue dropped', async () => {
    const { result } = await live()
    vi.useFakeTimers()
    api.moveCard.mockReturnValue(new Promise(() => {}))
    const one = start(() => result.current.moveCard(100, 10, 20, 0, 1))
    const two = start(() => result.current.moveCard(100, 20, 30, 0, 1))
    offline()

    await act(() => vi.advanceTimersByTimeAsync(MOVE_TIMEOUT_MS))

    expect(await one).toMatch(/too long/)
    expect(await two).toMatch(/too long/)
    expect(api.moveCard).toHaveBeenCalledTimes(1)
    expect(api.moveCard.mock.calls[0][4].aborted).toBe(true)
    expect(layout(result)).toEqual([[10, [100, 101]], [20, []], [30, []]])
    expect(api.getBoard).toHaveBeenCalledWith(1)
  })
})
