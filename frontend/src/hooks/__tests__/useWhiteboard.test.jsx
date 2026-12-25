import { beforeEach, describe, expect, test, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

vi.mock('../../api/whiteboardApi', () => ({
  getWhiteboard: vi.fn(),
  addTasks: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  pushTask: vi.fn(),
  clearFinishedTasks: vi.fn(),
  addCards: vi.fn(),
  saveLayout: vi.fn(),
  createShapes: vi.fn(),
  updateShape: vi.fn(),
  deleteShape: vi.fn(),
  createArrows: vi.fn(),
  deleteArrow: vi.fn(),
  removeFromWhiteboard: vi.fn(),
}))

import * as api from '../../api/whiteboardApi'
import { useWhiteboard } from '../useWhiteboard'

const item = (id, name = `Task ${id}`, extra = {}) => ({ id, name, card: null, version: 0, ...extra })
const list = (...items) => ({ items, limit: 200, shapes: [], arrows: [], shapeLimit: 300, arrowLimit: 500 })
const note = (id, extra = {}) => ({ id, kind: 'NOTE', x: 0, y: 0, width: 200, height: 160, text: '', color: 'YELLOW', version: 0, ...extra })
const arrow = (id, from, to) => ({ id, from, to })
const canvas = (extra) => ({ ...list(item(1, 'Task 1', { x: 0, y: 0 })), shapes: [note(5)], ...extra })
const ITEM1 = { type: 'ITEM', id: 1 }
const SHAPE5 = { type: 'SHAPE', id: 5 }
const deferred = () => {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}
const names = result => result.current.items.map(i => i.name)

async function loaded(boardId = 1) {
  const hook = renderHook(({ id }) => useWhiteboard(id), { initialProps: { id: boardId } })
  await waitFor(() => expect(hook.result.current.available).toBe(true))
  return hook
}

beforeEach(() => {
  vi.resetAllMocks()
  api.getWhiteboard.mockResolvedValue(list(item(1)))
})

describe('loading', () => {
  test('stays hidden, and settled, when the first load fails', async () => {
    api.getWhiteboard.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }))
    const { result } = renderHook(() => useWhiteboard(1))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.available).toBe(false)
  })

  test('keeps what is shown when a later refetch fails', async () => {
    const { result } = await loaded()
    api.getWhiteboard.mockRejectedValue(new Error('offline'))
    await act(() => result.current.refresh())
    expect(result.current.available).toBe(true)
    expect(names(result)).toEqual(['Task 1'])
  })

  test('a live refetch replaces the list', async () => {
    const { result } = await loaded()
    api.getWhiteboard.mockResolvedValue(list(item(1), item(2)))
    await act(() => result.current.refresh())
    expect(names(result)).toEqual(['Task 1', 'Task 2'])
  })

  test('drops an older answer that arrives after a newer one', async () => {
    const { result } = await loaded()
    const slow = deferred()
    api.getWhiteboard.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(list(item(2, 'Newer')))
    let first
    await act(async () => {
      first = result.current.refresh()
      await result.current.refresh()
      slow.resolve(list(item(3, 'Older')))
      await first
    })
    expect(names(result)).toEqual(['Newer'])
  })

  test('ignores a late answer for the previous board', async () => {
    const slow = deferred()
    api.getWhiteboard.mockReturnValueOnce(slow.promise).mockResolvedValueOnce(list(item(2, 'Board two')))
    const hook = renderHook(({ id }) => useWhiteboard(id), { initialProps: { id: 1 } })
    hook.rerender({ id: 2 })
    await waitFor(() => expect(names(hook.result)).toEqual(['Board two']))
    await act(async () => slow.resolve(list(item(1, 'Board one'))))
    expect(names(hook.result)).toEqual(['Board two'])
  })

  test('shows nothing of the previous board while the next loads', async () => {
    const hook = await loaded()
    api.getWhiteboard.mockReturnValue(new Promise(() => {}))
    hook.rerender({ id: 2 })
    expect(hook.result.current.available).toBe(false)
    expect(hook.result.current.items).toEqual([])
  })
})

describe('writes', () => {
  test('a refetch asked before a write cannot undo it', async () => {
    const { result } = await loaded()
    const stale = deferred()
    api.getWhiteboard.mockReturnValueOnce(stale.promise).mockReturnValue(new Promise(() => {}))
    api.addTasks.mockResolvedValue(list(item(2, 'Added')))
    await act(async () => {
      const refetch = result.current.refresh()
      await result.current.add([{ name: 'Added' }])
      stale.resolve(list(item(1)))
      await refetch
    })
    expect(names(result)).toEqual(['Task 1', 'Added'])
  })

  test('pushing twice sends once', async () => {
    const { result } = await loaded()
    const answer = deferred()
    api.pushTask.mockReturnValue(answer.promise)
    let first, second
    act(() => {
      first = result.current.push(1)
      second = result.current.push(1)
    })
    expect(result.current.pushing.has(1)).toBe(true)
    await act(async () => {
      answer.resolve({ item: item(1, 'Task 1', { card: { cardId: 4 } }), card: {} })
      await first
    })
    expect(await second).toBeNull()
    expect(api.pushTask).toHaveBeenCalledTimes(1)
    expect(result.current.pushing.has(1)).toBe(false)
  })

  test('a refused write rejects and fetches the list again', async () => {
    const { result } = await loaded()
    api.pushTask.mockRejectedValue(Object.assign(new Error('This task is already on the board'), { status: 409 }))
    api.getWhiteboard.mockResolvedValue(list(item(1, 'Theirs')))
    await act(async () => {
      await expect(result.current.push(1)).rejects.toThrow('already on the board')
    })
    await waitFor(() => expect(names(result)).toEqual(['Theirs']))
  })

  test('edit, delete and clear finished change the list', async () => {
    api.getWhiteboard.mockResolvedValue(list(item(1), item(2, 'Old', { card: { status: 'DONE' } }), item(3)))
    const { result } = await loaded()
    api.getWhiteboard.mockReturnValue(new Promise(() => {}))
    api.updateTask.mockResolvedValue(item(1, 'Renamed'))
    await act(() => result.current.update(1, { name: 'Renamed', version: 0 }))
    await act(() => result.current.remove(3))
    await act(() => result.current.clearFinished())
    expect(names(result)).toEqual(['Renamed'])
    expect(api.updateTask).toHaveBeenCalledWith(1, { name: 'Renamed', version: 0 })
    expect(api.clearFinishedTasks).toHaveBeenCalledWith(1)
  })
})

describe('the canvas', () => {
  beforeEach(() => {
    api.getWhiteboard.mockResolvedValue(canvas({ arrows: [arrow(9, ITEM1, SHAPE5)] }))
  })
  const at = result => [result.current.items[0].x, result.current.shapes[0].x]
  const layout = { items: [{ id: 1, x: 100.4, y: 0 }], shapes: [{ id: 5, x: 50, y: 0, width: 200, height: 160 }] }

  test('a server without shapes has no canvas, but the board still has a whiteboard', async () => {
    api.getWhiteboard.mockResolvedValue({ items: [], limit: 200 })
    const { result } = renderHook(() => useWhiteboard(1))
    await waitFor(() => expect(result.current.settled).toBe(true))
    expect(result.current.available).toBe(false)
    expect(result.current.supported).toBe(true)
  })

  test('gives shapes, arrows and limits', async () => {
    const { result } = await loaded()
    expect(result.current.shapes).toHaveLength(1)
    expect(result.current.arrows).toHaveLength(1)
    expect([result.current.limit, result.current.shapeLimit, result.current.arrowLimit]).toEqual([200, 300, 500])
  })

  test('a move shows at once, is sent once in whole units, and survives a refetch in flight', async () => {
    const { result } = await loaded()
    const answer = deferred()
    api.saveLayout.mockReturnValue(answer.promise)
    let moving
    await act(async () => { moving = result.current.move(layout) })
    expect(at(result)).toEqual([100, 50])
    expect(api.saveLayout).toHaveBeenCalledTimes(1)
    expect(api.saveLayout.mock.calls[0][1].items).toEqual([{ id: 1, x: 100, y: 0 }])

    await act(() => result.current.refresh())
    expect(at(result)).toEqual([100, 50])

    api.getWhiteboard.mockReturnValue(new Promise(() => {}))
    await act(async () => { answer.resolve(null); await moving })
    expect(at(result)).toEqual([100, 50])
  })

  test('an answer asked before the move was saved cannot move it back', async () => {
    const { result } = await loaded()
    const stale = deferred()
    api.saveLayout.mockResolvedValue(null)
    api.getWhiteboard.mockReturnValueOnce(stale.promise).mockReturnValue(new Promise(() => {}))
    await act(async () => {
      const refetch = result.current.refresh()
      await result.current.move(layout)
      stale.resolve(canvas())
      await refetch
    })
    expect(at(result)).toEqual([100, 50])
  })

  test('a failed move snaps back and rejects', async () => {
    const { result } = await loaded()
    api.saveLayout.mockRejectedValue(new Error('No connection'))
    await act(async () => { await expect(result.current.move(layout)).rejects.toThrow('No connection') })
    expect(at(result)).toEqual([0, 0])
  })

  test('two moves of one thing are sent in order and the last one stays', async () => {
    const { result } = await loaded()
    const first = deferred()
    api.saveLayout.mockReturnValueOnce(first.promise).mockResolvedValue(null)
    let a, b
    await act(async () => {
      a = result.current.move({ items: [{ id: 1, x: 10, y: 0 }], shapes: [] })
      b = result.current.move({ items: [{ id: 1, x: 20, y: 0 }], shapes: [] })
    })
    expect(api.saveLayout).toHaveBeenCalledTimes(1)
    api.getWhiteboard.mockReturnValue(new Promise(() => {}))
    await act(async () => { first.resolve(null); await Promise.all([a, b]) })
    expect(api.saveLayout).toHaveBeenCalledTimes(2)
    expect(result.current.items[0].x).toBe(20)
  })

  test('creating, changing and deleting shapes and arrows', async () => {
    const { result } = await loaded()
    api.getWhiteboard.mockReturnValue(new Promise(() => {}))
    api.createShapes.mockResolvedValue({ shapes: [note(6)] })
    api.updateShape.mockResolvedValue(note(5, { text: 'Hi', version: 1 }))
    api.createArrows.mockResolvedValue({ arrows: [arrow(10, ITEM1, { type: 'SHAPE', id: 6 })] })
    await act(() => result.current.addShapes([{ kind: 'NOTE' }]))
    await act(() => result.current.updateShape(5, { text: 'Hi', version: 0 }))
    await act(() => result.current.addArrows([{}]))
    expect(result.current.shapes.map(s => [s.id, s.text])).toEqual([[5, 'Hi'], [6, '']])
    expect(result.current.arrows.map(a => a.id)).toEqual([9, 10])

    await act(() => result.current.removeArrow(10))
    await act(() => result.current.removeShape(5))
    expect(result.current.shapes.map(s => s.id)).toEqual([6])
    expect(result.current.arrows).toEqual([])
  })

  test('a deleted task takes its arrows with it, and cards can be placed', async () => {
    const { result } = await loaded()
    api.getWhiteboard.mockReturnValue(new Promise(() => {}))
    api.addCards.mockResolvedValue({ items: [item(2, 'Card', { card: { cardId: 4 } })] })
    await act(() => result.current.addCards([{ cardId: 4, x: 0, y: 0 }]))
    await act(() => result.current.remove(1))
    expect(result.current.items.map(i => i.id)).toEqual([2])
    expect(result.current.arrows).toEqual([])
  })
})

describe('bulk removal and slow saves', () => {
  beforeEach(() => {
    api.getWhiteboard.mockResolvedValue(canvas({ arrows: [arrow(9, ITEM1, SHAPE5)] }))
  })

  test('removes in chunks of 1000 and fetches once', async () => {
    const { result } = await loaded()
    api.removeFromWhiteboard.mockResolvedValue(null)
    api.getWhiteboard.mockClear().mockReturnValue(new Promise(() => {}))
    const arrows = Array.from({ length: 1001 }, (_, i) => i + 100)
    await act(() => result.current.removeMany({ items: [1], shapes: [], arrows }))

    const sent = api.removeFromWhiteboard.mock.calls.map(([, gone]) => gone.items.length + gone.shapes.length + gone.arrows.length)
    expect(sent).toEqual([1000, 2])
    expect(api.getWhiteboard).toHaveBeenCalledTimes(1)
    expect(result.current.items).toEqual([])
    expect(result.current.arrows).toEqual([])
  })

  test('a hung layout save gives up, snaps back and lets the next one through', async () => {
    const { result } = await loaded()
    vi.useFakeTimers()
    api.getWhiteboard.mockReturnValue(new Promise(() => {}))
    api.saveLayout.mockReturnValueOnce(new Promise(() => {})).mockResolvedValue(null)
    let first, second
    await act(async () => {
      first = result.current.move({ items: [{ id: 1, x: 10, y: 0 }], shapes: [] }).catch(err => err)
      second = result.current.move({ items: [], shapes: [{ id: 5, x: 30, y: 0, width: 200, height: 160 }] })
    })
    await act(() => vi.advanceTimersByTimeAsync(20000))
    await act(() => second)
    expect((await first).message).toMatch(/took too long/)
    expect(api.saveLayout.mock.calls[0][2].aborted).toBe(true)
    expect(result.current.items[0].x).toBe(0)
    expect(result.current.shapes[0].x).toBe(30)
    vi.useRealTimers()
  })
})

describe('after a card move', () => {
  const placed = () => list(item(1, 'Task 1', { card: { cardId: 100, columnName: 'Todo' } }))

  test('refetches when that card is on the whiteboard, so its chip follows', async () => {
    api.getWhiteboard.mockResolvedValue(placed())
    const { result } = await loaded()
    api.getWhiteboard.mockResolvedValue(list(item(1, 'Task 1', { card: { cardId: 100, columnName: 'Done' } })))

    await act(async () => { await result.current.refreshForCard(100) })

    expect(result.current.items[0].card.columnName).toBe('Done')
  })

  test('asks nothing when the card is not on it', async () => {
    api.getWhiteboard.mockResolvedValue(placed())
    const { result } = await loaded()
    api.getWhiteboard.mockClear()

    await act(async () => { await result.current.refreshForCard(101) })

    expect(api.getWhiteboard).not.toHaveBeenCalled()
  })

  test('refetches while an earlier answer is still awaited, which may hold the card', async () => {
    const { result } = await loaded()
    api.getWhiteboard.mockClear()
    api.getWhiteboard.mockReturnValue(new Promise(() => {}))

    act(() => {
      result.current.refresh()
      result.current.refreshForCard(101)
    })

    expect(api.getWhiteboard).toHaveBeenCalledTimes(2)
  })

  test('refetches when nothing has been loaded to judge by', async () => {
    api.getWhiteboard.mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useWhiteboard(1))
    await waitFor(() => expect(result.current.settled).toBe(true))
    api.getWhiteboard.mockClear()

    await act(async () => { await result.current.refreshForCard(101) })

    expect(api.getWhiteboard).toHaveBeenCalledTimes(1)
  })
})
