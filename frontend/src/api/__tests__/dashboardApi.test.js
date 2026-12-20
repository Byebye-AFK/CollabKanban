import { describe, test, expect, vi, afterEach } from 'vitest'
import {
  normalizeWorkspace,
  relativeTime,
  withBoard,
  deleteWorkspace,
  forgetVisit,
  getRecent,
  rememberVisit,
} from '../dashboardApi'

/** Exactly the shape Spring's WorkSpaceResponse serialises. */
const apiWorkspace = {
  workSpaceId: 7,
  name: 'Product Core',
  isManager: true,
  isOwner: true,
  capabilities: { canManageWorkspace: true, canDeleteWorkspace: true, canCreateTeam: true, canCreateBoardWithNewTeam: true },
  managers: [{ userId: 11, userName: 'Sara Nolan', userEmail: 'sara@example.com' }],
  members: [
    { userId: 11, userName: 'Sara Nolan', userEmail: 'sara@example.com' },
    { userId: 12, userName: 'Dan Kite', userEmail: 'dan@example.com' },
  ],
  teams: [
    {
      teamId: 3,
      teamName: 'Design',
      count: 4,
      myRole: 'TEAM_LEADER',
      capabilities: { canManageTeam: true, canCreateBoard: true, canDelete: true },
      members: [{ userId: 11, userName: 'Sara Nolan', userEmail: 'sara@example.com', role: 'TEAM_LEADER', addedAt: '2026-01-02T03:04:05Z' }],
    },
  ],
  boards: [{ boardId: 1, name: 'Sprint 24', teamId: 3, teamName: 'Design', myRole: 'TEAM_LEADER', isManager: true, canEdit: true, canManage: true, columns: [{ columnId: 1, name: 'Done', cards: [{}] }] }],
}

describe('normalizeWorkspace', () => {
  test('maps the API workSpaceId onto workspaceId', () => {
    expect(normalizeWorkspace(apiWorkspace).workspaceId).toBe(7)
  })

  test('flattens member objects down to display names', () => {
    expect(normalizeWorkspace(apiWorkspace).members).toEqual(['Sara Nolan', 'Dan Kite'])
  })

  test('falls back to the email when a member has no name', () => {
    const ws = { ...apiWorkspace, members: [{ userEmail: 'nobody@example.com' }] }

    expect(normalizeWorkspace(ws).members).toEqual(['nobody@example.com'])
  })

  test('passes plain string members through untouched', () => {
    const ws = { ...apiWorkspace, members: ['Aria Patel'] }

    expect(normalizeWorkspace(ws).members).toEqual(['Aria Patel'])
  })

  test('keeps each member\'s id alongside their name as people', () => {
    expect(normalizeWorkspace(apiWorkspace).people).toEqual([
      { userId: 11, name: 'Sara Nolan', email: 'sara@example.com' },
      { userId: 12, name: 'Dan Kite', email: 'dan@example.com' },
    ])
  })

  test('gives plain string members a null id, so they can never be submitted', () => {
    const ws = { ...apiWorkspace, members: ['Aria Patel'] }

    expect(normalizeWorkspace(ws).people).toEqual([{ userId: null, name: 'Aria Patel', email: null }])
  })

  test('maps a team\'s members onto people', () => {
    const [team] = normalizeWorkspace(apiWorkspace).teams

    expect(team.id).toBe(3)
    expect(team.members).toEqual([{ userId: 11, name: 'Sara Nolan', email: 'sara@example.com', role: 'TEAM_LEADER', addedAt: '2026-01-02T03:04:05Z' }])
  })

  test('maps teamName/count onto name/memberCount and gives each team an id', () => {
    const [team] = normalizeWorkspace(apiWorkspace).teams

    expect(team).toMatchObject({ name: 'Design', memberCount: 4 })
    expect(team.id).toBeTruthy()
  })

  test('carries the workspace flags and capabilities the server sent', () => {
    const ws = normalizeWorkspace(apiWorkspace)

    expect(ws).toMatchObject({ isManager: true, isOwner: true })
    expect(ws).not.toHaveProperty('role')
    expect(ws.capabilities).toEqual(apiWorkspace.capabilities)
    expect(ws.managers).toEqual([{ userId: 11, name: 'Sara Nolan', email: 'sara@example.com' }])
  })

  test('carries each team\'s myRole, capabilities and member roles', () => {
    const [team] = normalizeWorkspace(apiWorkspace).teams

    expect(team.myRole).toBe('TEAM_LEADER')
    expect(team.capabilities).toEqual({ canManageTeam: true, canCreateBoard: true, canDelete: true })
    expect(team.members[0]).toMatchObject({ userId: 11, role: 'TEAM_LEADER', addedAt: '2026-01-02T03:04:05Z' })
  })

  test('carries each board\'s team name and access flags', () => {
    const [board] = normalizeWorkspace(apiWorkspace).boards

    expect(board).toMatchObject({ teamId: 3, teamName: 'Design', myRole: 'TEAM_LEADER', canEdit: true, canManage: true })
  })

  test('treats missing flags as no access', () => {
    const [board] = normalizeWorkspace({ boards: [{ boardId: 2, name: 'X' }] }).boards

    expect(board).toMatchObject({ myRole: null, canEdit: false, canManage: false })
  })

  test('keeps board columns so progress can be derived from them', () => {
    const [board] = normalizeWorkspace(apiWorkspace).boards

    expect(board).toMatchObject({ boardId: 1, name: 'Sprint 24' })
    expect(board.columns).toHaveLength(1)
  })

  test('keeps an already-normalised shape unchanged', () => {
    const shaped = {
      workspaceId: 1,
      name: 'Growth Lab',
      isManager: true,
      isOwner: false,
      members: ['Aria Patel'],
      teams: [{ id: 't5', name: 'Content', memberCount: 3 }],
      boards: [{ boardId: 4, name: 'Q3 Campaigns', cards: 22, done: 9 }],
    }

    expect(normalizeWorkspace(shaped)).toMatchObject(shaped)
  })

  test('omits card counters a board never carried', () => {
    const [board] = normalizeWorkspace(apiWorkspace).boards

    expect(board).not.toHaveProperty('cards')
    expect(board).not.toHaveProperty('done')
  })

  test('degrades to empty lists rather than throwing on a sparse payload', () => {
    const result = normalizeWorkspace({}, 3)

    expect(result).toEqual({
      workspaceId: 3,
      name: 'Untitled workspace',
      isManager: false,
      isOwner: false,
      capabilities: {},
      members: [],
      people: [],
      managers: [],
      me: null,
      teams: [],
      boards: [],
    })
  })
})

describe('relativeTime', () => {
  test('returns an em dash when there is no timestamp', () => {
    expect(relativeTime(null)).toBe('—')
  })

  test('describes the last minute as just now', () => {
    expect(relativeTime(Date.now())).toBe('just now')
  })

  test('counts in minutes, then hours, then days', () => {
    const minute = 60_000
    expect(relativeTime(Date.now() - 5 * minute)).toBe('5m ago')
    expect(relativeTime(Date.now() - 180 * minute)).toBe('3h ago')
    expect(relativeTime(Date.now() - 60 * 24 * minute)).toBe('yesterday')
    expect(relativeTime(Date.now() - 60 * 24 * 3 * minute)).toBe('3d ago')
  })
})

// Each test loads a fresh copy of the module, since the cache is
// module state and must start empty.
describe('getCachedWorkspaces', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  const loadFresh = async () => {
    vi.resetModules()
    return import('../dashboardApi')
  }

  test('is empty before the dashboard has loaded', async () => {
    const api = await loadFresh()

    expect(api.getCachedWorkspaces()).toEqual([])
  })

  test('holds the workspaces from the last load', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [apiWorkspace] }))
    const api = await loadFresh()

    await api.getDashboard()

    expect(api.getCachedWorkspaces().map(w => w.name)).toEqual(['Product Core'])
  })

  test('clearCachedWorkspaces forgets the last load', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [apiWorkspace] }))
    const api = await loadFresh()
    await api.getDashboard()

    api.clearCachedWorkspaces()

    expect(api.getCachedWorkspaces()).toEqual([])
  })

  test('rejects, with no sample workspaces, when the load fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    const api = await loadFresh()

    await expect(api.getDashboard()).rejects.toThrow('offline')
    expect(api.getCachedWorkspaces()).toEqual([])
  })

  test('treats an empty list as a real answer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => [] }))
    const api = await loadFresh()

    const result = await api.getDashboard()

    expect(result.workspaces).toEqual([])
    expect(result).not.toHaveProperty('live')
  })
})

describe('createWorkspace', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const loadFresh = async () => {
    vi.resetModules()
    return import('../dashboardApi')
  }

  test('posts the trimmed name, normalises the reply and caches it', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ workSpaceId: 42, name: 'Ops', isManager: true, isOwner: true, boards: [], teams: [], members: [] }),
    })
    vi.stubGlobal('fetch', fetchMock)
    const api = await loadFresh()

    const created = await api.createWorkspace('  Ops  ')

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/workspace\/create$/)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ name: 'Ops' })
    expect(created).toMatchObject({ workspaceId: 42, name: 'Ops', isManager: true, isOwner: true, boards: [], teams: [] })
    expect(api.getCachedWorkspaces().map(w => w.workspaceId)).toEqual([42])
  })

  test('refuses a blank name without calling the server', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const api = await loadFresh()

    await expect(api.createWorkspace('   ')).rejects.toThrow('Give the workspace a name.')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('withBoard', () => {
  const workspaces = [
    { workspaceId: 7, name: 'Backend Team', boards: [{ boardId: 1, name: 'First Board' }] },
    { workspaceId: 8, name: 'Growth', boards: [] },
  ]

  test('appends a normalised board to the matching workspace only', () => {
    const next = withBoard(workspaces, 7, { boardId: 9, name: 'Sprint 25', teamId: 4, columns: [] })

    expect(next[0].boards).toHaveLength(2)
    expect(next[0].boards[0]).toEqual({ boardId: 1, name: 'First Board' })
    expect(next[0].boards[1]).toMatchObject({ boardId: 9, name: 'Sprint 25', teamId: 4, columns: [] })
    expect(next[1]).toBe(workspaces[1])
  })

  test('does not mutate the input', () => {
    withBoard(workspaces, 7, { boardId: 9, name: 'Sprint 25' })

    expect(workspaces[0].boards).toHaveLength(1)
  })
})

describe('normalizeWorkspace boards', () => {
  test('keeps the team a board belongs to', () => {
    const ws = normalizeWorkspace({ boards: [{ boardId: 1, name: 'A', teamId: 3 }] })

    expect(ws.boards[0].teamId).toBe(3)
  })
})

describe('forgetVisit', () => {
  afterEach(() => localStorage.clear())

  test('drops one board and leaves the rest of the recent list', () => {
    rememberVisit({ boardId: 1, name: 'Sprint', workspaceName: 'Product Core' })
    rememberVisit({ boardId: 2, name: 'Roadmap', workspaceName: 'Product Core' })

    forgetVisit(2)

    expect(getRecent().map(r => r.boardId)).toEqual([1])
  })
})

describe('deleteWorkspace', () => {
  afterEach(() => vi.unstubAllGlobals())

  test('sends DELETE /workspace/{id}', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ workSpaceId: 7, name: 'Product Core' }),
    })
    vi.stubGlobal('fetch', fetchMock)

    const deleted = await deleteWorkspace(7)

    const [url, options] = fetchMock.mock.calls[0]
    expect(url).toBe('http://localhost:8080/workspace/7')
    expect(options.method).toBe('DELETE')
    expect(deleted.workSpaceId).toBe(7)
  })

  test('rejects a missing id before calling the server', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(deleteWorkspace(undefined)).rejects.toThrow('Workspace is required.')
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('cacheWorkspace', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  test('replaces the cached workspace with the same id', async () => {
    vi.resetModules()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([{ workSpaceId: 7, name: 'A' }, { workSpaceId: 8, name: 'B' }]),
    }))
    const api = await import('../dashboardApi')
    await api.getDashboard()
    const [, other] = api.getCachedWorkspaces()

    api.cacheWorkspace({ workspaceId: 7, name: 'A2' })

    expect(api.getCachedWorkspaces()[0].name).toBe('A2')
    expect(api.getCachedWorkspaces()[1]).toBe(other)
  })

  test('forgetWorkspace and forgetBoard drop them from the cache', async () => {
    vi.resetModules()
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve([
        { workSpaceId: 7, name: 'A', boards: [{ boardId: 1, name: 'One' }, { boardId: 2, name: 'Two' }] },
        { workSpaceId: 8, name: 'B', boards: [{ boardId: 3, name: 'Three' }] },
      ]),
    }))
    const api = await import('../dashboardApi')
    await api.getDashboard()

    api.forgetBoard(1)
    expect(api.getCachedWorkspaces()[0].boards.map(b => b.boardId)).toEqual([2])
    expect(api.getCachedWorkspaces()[1].boards.map(b => b.boardId)).toEqual([3])

    api.forgetWorkspace(8)
    expect(api.getCachedWorkspaces().map(w => w.workspaceId)).toEqual([7])
  })
})
