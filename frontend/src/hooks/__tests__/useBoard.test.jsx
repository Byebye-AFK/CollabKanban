import { describe, test, expect, beforeEach, vi } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'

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
  isSocketConnected: vi.fn(() => false),
}))

import { useBoard } from '../useBoard'
import { getBoard, createCard, moveCard as apiMoveCard, updateCard } from '../../api/boardApi'
import { subscribeToBoard, subscribeToConnection } from '../../api/socket'
import * as boardApi from '../../api/boardApi'

/** Board with one card in Todo and an empty Doing column. */
const boardFixture = () => ({
  boardId: 1,
  name: 'Sprint',
  columns: [
    {
      columnId: 10,
      name: 'Todo',
      position: 1,
      cards: [{ cardId: 100, title: 'Card A', position: 1000 }],
    },
    { columnId: 20, name: 'Doing', position: 2, cards: [] },
  ],
})

/** Renders the hook with a board already loaded. */
async function renderLoadedBoard() {
  const { result } = renderHook(() => useBoard())
  await act(async () => {
    await result.current.loadBoard(1)
  })
  return result
}

const columnById = (board, columnId) =>
  board.columns.find(c => c.columnId === columnId)

beforeEach(() => {
  vi.clearAllMocks()
  getBoard.mockResolvedValue(boardFixture())
  apiMoveCard.mockResolvedValue({ cardId: 100, title: 'Card A', position: 1000 })
  subscribeToBoard.mockReturnValue(vi.fn())
  subscribeToConnection.mockReturnValue(vi.fn())
})

describe('moveCard', () => {
  test('sends the move over REST', async () => {
    // Arrange
    const result = await renderLoadedBoard()

    // Act
    await act(async () => {
      await result.current.moveCard(100, 10, 20, 0)
    })

    // Assert
    expect(apiMoveCard).toHaveBeenCalledWith(100, 20, 1000, undefined, expect.any(AbortSignal))
  })

  test('sends the version the client last saw', async () => {
    const fixture = boardFixture()
    fixture.columns[0].cards[0] = { ...fixture.columns[0].cards[0], version: 3 }
    getBoard.mockResolvedValue(fixture)
    const result = await renderLoadedBoard()

    await act(async () => {
      await result.current.moveCard(100, 10, 20, 0)
    })

    expect(apiMoveCard).toHaveBeenCalledWith(100, 20, 1000, 3, expect.any(AbortSignal))
  })

  test('stores the version from the move response on the card', async () => {
    const result = await renderLoadedBoard()
    apiMoveCard.mockResolvedValue({ cardId: 100, title: 'Card A', position: 1000, version: 4 })

    await act(async () => {
      await result.current.moveCard(100, 10, 20, 0)
    })

    expect(columnById(result.current.board, 20).cards[0].version).toBe(4)
  })

  test('applies the move optimistically before the server answers', async () => {
    const result = await renderLoadedBoard()
    let resolveMove
    apiMoveCard.mockReturnValue(new Promise(resolve => { resolveMove = resolve }))

    let pending
    act(() => {
      pending = result.current.moveCard(100, 10, 20, 0)
    })

    expect(columnById(result.current.board, 20).cards).toHaveLength(1)
    expect(columnById(result.current.board, 10).cards).toHaveLength(0)

    await act(async () => {
      resolveMove({ cardId: 100 })
      await pending
    })
  })

  test('does not refetch on success: the broadcast drives that', async () => {
    const result = await renderLoadedBoard()
    getBoard.mockClear()

    await act(async () => {
      await result.current.moveCard(100, 10, 20, 0)
    })

    expect(getBoard).not.toHaveBeenCalled()
  })

  test('restores the previous board when the server rejects the move', async () => {
    const result = await renderLoadedBoard()
    apiMoveCard.mockRejectedValue(new Error('API 500: boom'))

    await act(async () => {
      await expect(result.current.moveCard(100, 10, 20, 0)).rejects.toThrow('boom')
    })

    expect(columnById(result.current.board, 10).cards).toHaveLength(1)
    expect(columnById(result.current.board, 20).cards).toHaveLength(0)
  })

  test('refetches the board when the server reports a conflict', async () => {
    // 409 means someone else moved the card first: server state wins.
    const result = await renderLoadedBoard()
    const conflict = new Error('API 409: version mismatch')
    conflict.status = 409
    apiMoveCard.mockRejectedValue(conflict)
    getBoard.mockClear()

    await act(async () => {
      await expect(result.current.moveCard(100, 10, 20, 0)).rejects.toThrow()
    })

    await waitFor(() => expect(getBoard).toHaveBeenCalledWith(1))
  })
})

describe('board socket', () => {
  test('subscribes to the board on connect', async () => {
    const result = await renderLoadedBoard()

    act(() => {
      result.current.connectBoardSocket(1)
    })

    expect(subscribeToBoard).toHaveBeenCalledWith(1, expect.any(Object))
  })

  test('refetches the board when another user broadcasts a move', async () => {
    const result = await renderLoadedBoard()
    act(() => {
      result.current.connectBoardSocket(1)
    })
    getBoard.mockClear()

    const { onMessage } = subscribeToBoard.mock.calls[0][1]
    await act(async () => {
      onMessage({ cardId: 100, targetColumnId: 20 })
    })

    expect(getBoard).toHaveBeenCalledWith(1)
  })

  test('refetches after a reconnect, to cover events missed while offline', async () => {
    const result = await renderLoadedBoard()
    act(() => {
      result.current.connectBoardSocket(1)
    })
    getBoard.mockClear()

    const { onResync } = subscribeToBoard.mock.calls[0][1]
    await act(async () => {
      onResync()
    })

    expect(getBoard).toHaveBeenCalledWith(1)
  })

  test('does not resubscribe when asked for the board it is already on', async () => {
    const result = await renderLoadedBoard()

    act(() => {
      result.current.connectBoardSocket(1)
      result.current.connectBoardSocket(1)
    })

    expect(subscribeToBoard).toHaveBeenCalledTimes(1)
  })

  test('unsubscribes on disconnect', async () => {
    const unsubscribe = vi.fn()
    subscribeToBoard.mockReturnValue(unsubscribe)
    const result = await renderLoadedBoard()

    act(() => {
      result.current.connectBoardSocket(1)
    })
    act(() => {
      result.current.disconnectBoardSocket()
    })

    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })

  test('ignores a connect request with no board id', async () => {
    const result = await renderLoadedBoard()

    act(() => {
      result.current.connectBoardSocket(undefined)
    })

    expect(subscribeToBoard).not.toHaveBeenCalled()
  })

  test('reports live updates as off until the socket connects', async () => {
    const result = await renderLoadedBoard()

    expect(result.current.isLive).toBe(false)
  })

  test('reports live updates as on once the socket connects', async () => {
    const result = await renderLoadedBoard()
    const listener = subscribeToConnection.mock.calls[0][0]

    act(() => {
      listener(true)
    })

    expect(result.current.isLive).toBe(true)
  })
})

const deferred = () => {
  let resolve
  const promise = new Promise(res => { resolve = res })
  return { promise, resolve }
}

/** A live broadcast, as the socket delivers one. */
async function broadcast() {
  await act(async () => {
    subscribeToBoard.mock.calls[0][1].onMessage({ change: 'cards' })
  })
}

async function renderLiveBoard(onChange) {
  const result = await renderLoadedBoard()
  act(() => { result.current.connectBoardSocket(1, onChange) })
  return result
}

const titles = result => result.current.board.columns.flatMap(c => c.cards).map(c => c.title)

const withNewCard = () => {
  const fixture = boardFixture()
  fixture.columns[0].cards.push({ cardId: 101, title: 'New', position: 2000 })
  return fixture
}

describe('live refetches and our own writes', () => {
  test('the same subscription tells the whiteboard', async () => {
    const onChange = vi.fn()
    await renderLiveBoard(onChange)

    await broadcast()

    expect(onChange).toHaveBeenCalledWith(1)
    expect(subscribeToBoard).toHaveBeenCalledTimes(1)
  })

  test('a refetch shows no loading state and a failed one keeps the board', async () => {
    const result = await renderLiveBoard()
    getBoard.mockRejectedValue(new Error('offline'))

    await broadcast()

    expect(result.current.loading).toBe(false)
    expect(result.current.error).toBeNull()
    expect(titles(result)).toEqual(['Card A'])
  })

  test('drops an older answer that arrives after a newer one', async () => {
    const result = await renderLiveBoard()
    const slow = deferred()
    getBoard.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(withNewCard())

    await broadcast()
    await broadcast()
    await act(async () => slow.resolve(boardFixture()))

    expect(titles(result)).toEqual(['Card A', 'New'])
  })

  test('a new card is never shown twice or lost while it is being saved', async () => {
    const result = await renderLiveBoard()
    const answer = deferred()
    createCard.mockReturnValue(answer.promise)
    let pending
    act(() => { pending = result.current.addCard({ columnId: 10, title: 'New' }) })

    // Our own broadcast can beat the response; the server already has the card.
    getBoard.mockResolvedValue(withNewCard())
    await broadcast()
    expect(titles(result)).toEqual(['Card A', 'New'])

    getBoard.mockClear()
    await act(async () => {
      answer.resolve({ cardId: 101, title: 'New', position: 2000 })
      await pending
    })
    expect(titles(result)).toEqual(['Card A', 'New'])
    expect(getBoard).toHaveBeenCalledTimes(1)
  })

  test('a refetch asked before a write was answered is asked again', async () => {
    const result = await renderLiveBoard()
    const stale = deferred()
    getBoard.mockReturnValueOnce(stale.promise).mockResolvedValue(withNewCard())
    createCard.mockResolvedValue({ cardId: 101, title: 'New', position: 2000 })

    await broadcast()
    await act(() => result.current.addCard({ columnId: 10, title: 'New' }))
    await act(async () => stale.resolve(boardFixture()))

    expect(titles(result)).toEqual(['Card A', 'New'])
  })
})

describe('editCard', () => {
  test('sends the changes and shows the saved card', async () => {
    const result = await renderLoadedBoard()
    updateCard.mockResolvedValue({ cardId: 100, title: 'Renamed', position: 1000, version: 2 })

    await act(() => result.current.editCard(100, { title: 'Renamed', version: 1 }))

    expect(updateCard).toHaveBeenCalledWith(100, { title: 'Renamed', version: 1 })
    expect(titles(result)).toEqual(['Renamed'])
  })

  test('refetches on a conflict and rejects', async () => {
    const result = await renderLoadedBoard()
    updateCard.mockRejectedValue(Object.assign(new Error('stale'), { status: 409 }))
    getBoard.mockClear()

    await act(async () => {
      await expect(result.current.editCard(100, { version: 1 })).rejects.toThrow('stale')
    })

    expect(getBoard).toHaveBeenCalledWith(1)
  })
})

const otherBoard = () => ({ boardId: 2, name: 'Beta', columns: [] })
const byId = id => Promise.resolve(id === 2 ? otherBoard() : boardFixture())
const failLater = () => {
  let reject
  const promise = new Promise((_, rej) => { reject = rej })
  return { promise, reject: (status) => reject(Object.assign(new Error('refused'), { status })) }
}

describe('a board that is no longer the current one', () => {
  test('a late background reload does not bring it back', async () => {
    getBoard.mockImplementation(byId)
    const result = await renderLoadedBoard()
    await act(() => result.current.loadBoard(2))
    getBoard.mockClear()

    await act(() => result.current.loadBoard(1, { silent: true }))

    expect(getBoard).not.toHaveBeenCalled()
    expect(result.current.board.name).toBe('Beta')
  })

  test('a late background reload does not strand the next board on loading', async () => {
    const result = await renderLoadedBoard()
    const beta = deferred()
    getBoard.mockImplementation(id => (id === 2 ? beta.promise : byId(id)))
    let pending
    act(() => { pending = result.current.loadBoard(2) })

    await act(() => result.current.loadBoard(1, { silent: true }))
    await act(async () => { beta.resolve(otherBoard()); await pending })

    expect(result.current.loading).toBe(false)
    expect(result.current.board.name).toBe('Beta')
  })

  test.each([
    ['moveCard', apiMoveCard, r => r.moveCard(100, 10, 20, 0)],
    ['deleteCard', 'deleteCard', r => r.deleteCard(100, 10)],
    ['deleteColumn', 'deleteColumn', r => r.deleteColumn(10)],
    ['changeColumnType', 'setColumnType', r => r.changeColumnType(10, 'DONE')],
    ['setKanbanMode', 'setKanbanMode', r => r.setKanbanMode(true)],
  ])('a failed %s does not restore it over the next board', async (_, api, run) => {
    getBoard.mockImplementation(byId)
    const result = await renderLoadedBoard()
    const answer = failLater()
    const send = typeof api === 'string' ? boardApi[api] : api
    send.mockReturnValue(answer.promise)
    let pending
    act(() => { pending = run(result.current).catch(() => {}) })
    await act(() => result.current.loadBoard(2))

    await act(async () => { answer.reject(409); await pending })

    expect(result.current.board.name).toBe('Beta')
  })

  test('a failed write on the same board restores, then fetches what others changed', async () => {
    const result = await renderLoadedBoard()
    boardApi.deleteCard.mockRejectedValue(new Error('boom'))
    getBoard.mockResolvedValue(withNewCard())

    await act(async () => {
      await expect(result.current.deleteCard(100, 10)).rejects.toThrow('boom')
    })

    expect(titles(result)).toEqual(['Card A', 'New'])
  })

  test('the reload after a refused move shows no loading state', async () => {
    const result = await renderLoadedBoard()
    apiMoveCard.mockRejectedValue(Object.assign(new Error('stale'), { status: 409 }))
    getBoard.mockReturnValue(new Promise(() => {}))

    await act(async () => {
      await expect(result.current.moveCard(100, 10, 20, 0)).rejects.toThrow()
    })

    expect(result.current.loading).toBe(false)
  })
})
