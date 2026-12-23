import { beforeEach, describe, expect, test, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

vi.mock('../../api/whiteboardApi', () => ({
  getWhiteboard: vi.fn(),
  addTasks: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  pushTask: vi.fn(),
  clearFinishedTasks: vi.fn(),
}))

import * as api from '../../api/whiteboardApi'
import { useWhiteboard } from '../useWhiteboard'

const item = (id, name = `Task ${id}`, extra = {}) => ({ id, name, card: null, version: 0, ...extra })
const list = (...items) => ({ items, limit: 200 })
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
