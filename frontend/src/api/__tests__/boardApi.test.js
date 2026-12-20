import { describe, test, expect, vi, afterEach } from 'vitest'
import { createBoard, deleteBoard, moveCard } from '../boardApi'

function mockFetch(body) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

describe('createBoard', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('posts the board with its workspace, team and position', async () => {
    const fetchMock = mockFetch({ boardId: 9, name: 'Sprint 25', teamId: 4, columns: [] })

    const board = await createBoard({ name: ' Sprint 25 ', workspaceId: 7, teamId: 4, position: 2 })

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:8080/board/create')
    expect(options.method).toBe('POST')
    expect(JSON.parse(options.body)).toEqual({ name: 'Sprint 25', workspaceId: 7, teamId: 4, position: 2 })
    expect(board.boardId).toBe(9)
  })

  test('rejects a blank name before calling the server', async () => {
    const fetchMock = mockFetch({})

    await expect(createBoard({ name: '  ', workspaceId: 7, teamId: 4 })).rejects.toThrow('Give the board a name.')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('sends no teamId when no team is picked, so the server makes one', async () => {
    const fetchMock = mockFetch({ boardId: 9, name: 'Sprint', teamId: 12, columns: [] })

    await createBoard({ name: 'Sprint', workspaceId: 7, teamId: null, position: 0 })

    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body).toEqual({ name: 'Sprint', workspaceId: 7, position: 0 })
    expect(body).not.toHaveProperty('teamId')
  })
})

describe('deleteBoard', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('sends DELETE /board/{id}', async () => {
    const fetchMock = mockFetch({ boardId: 9, name: 'Sprint 25' })

    const deleted = await deleteBoard(9)

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:8080/board/9')
    expect(options.method).toBe('DELETE')
    expect(deleted.boardId).toBe(9)
  })

  test('rejects a missing id before calling the server', async () => {
    const fetchMock = mockFetch({})

    await expect(deleteBoard(null)).rejects.toThrow('Board is required.')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('moveCard', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('sends the card version when the client has one', async () => {
    const fetchMock = mockFetch({ cardId: 5, version: 4 })

    const saved = await moveCard(5, 20, 2500, 3)

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:8080/card/move/5')
    expect(options.method).toBe('PUT')
    expect(JSON.parse(options.body)).toEqual({ targetColumnId: 20, position: 2500, version: 3 })
    expect(saved.version).toBe(4)
  })

  test('leaves the version out when the client has none', async () => {
    const fetchMock = mockFetch({ cardId: 5 })

    await moveCard(5, 20, 2500)

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ targetColumnId: 20, position: 2500 })
  })
})
