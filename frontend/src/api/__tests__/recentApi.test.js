import { describe, expect, test } from 'vitest'
import { recentBoards, recentTeams } from '../recentApi'

const team = (id, addedAt) => ({ id, name: `T${id}`, memberCount: 1, members: addedAt ? [{ userId: 1, addedAt }] : [] })
const ws = {
  workspaceId: 1, name: 'Core', me: { userId: 1 },
  teams: [team(1), team(2, '2026-01-02T00:00:00Z'), team(3, '2026-03-01T00:00:00Z')],
  boards: [{ boardId: 10, name: 'A', teamId: 1 }, { boardId: 11, name: 'B', teamId: 2 }, { boardId: 12, name: 'C', teamId: 2 }],
}
const feb = Date.parse('2026-02-01T00:00:00Z')

describe('recentBoards', () => {
  test('last opened first, then boards never opened', () => {
    const list = recentBoards([ws], [{ boardId: 12, at: 200 }, { boardId: 11, at: 100 }])
    expect(list.map(b => b.boardId)).toEqual([12, 11, 10])
    expect(list[2].lastVisitedAt).toBeNull()
  })

  test('ignores visits to boards the user can no longer see, and respects the count', () => {
    expect(recentBoards([ws], [{ boardId: 99, at: 300 }], 2).map(b => b.boardId)).toEqual([10, 11])
    expect(recentBoards([], [])).toEqual([])
  })
})

describe('recentTeams', () => {
  test('ranks by board opened or team joined, whichever is later', () => {
    expect(recentTeams([ws], [{ boardId: 10, at: feb }]).map(t => t.id)).toEqual([3, 1, 2])
    expect(recentTeams([ws], []).map(t => t.id)).toEqual([3, 2, 1])
  })
})
