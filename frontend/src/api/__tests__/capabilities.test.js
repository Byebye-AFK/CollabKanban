import { describe, test, expect } from 'vitest'
import {
  isWorkspaceManager,
  isWorkspaceOwner,
  canManageWorkspace,
  canDeleteWorkspace,
  canCreateTeam,
  canCreateBoardWithNewTeam,
  canManageTeam,
  canCreateBoardIn,
  canDeleteTeam,
  canEditBoard,
  canManageBoard,
  teamsWhereBoardCanBeCreated,
  REASONS,
} from '../capabilities'

describe('workspace flags', () => {
  const ws = {
    isManager: true,
    isOwner: false,
    capabilities: {
      canManageWorkspace: true,
      canDeleteWorkspace: false,
      canCreateTeam: true,
      canCreateBoardWithNewTeam: true,
    },
  }

  test('reads the server flags', () => {
    expect(isWorkspaceManager(ws)).toBe(true)
    expect(isWorkspaceOwner(ws)).toBe(false)
    expect(canManageWorkspace(ws)).toBe(true)
    expect(canDeleteWorkspace(ws)).toBe(false)
    expect(canCreateTeam(ws)).toBe(true)
    expect(canCreateBoardWithNewTeam(ws)).toBe(true)
  })

  test.each([null, undefined, {}, { capabilities: {} }, 'x'])('missing flags mean no (%j)', value => {
    for (const fn of [isWorkspaceManager, isWorkspaceOwner, canManageWorkspace, canDeleteWorkspace, canCreateTeam, canCreateBoardWithNewTeam]) {
      expect(fn(value)).toBe(false)
    }
  })

  test('only a literal true counts', () => {
    expect(canCreateTeam({ capabilities: { canCreateTeam: 'true' } })).toBe(false)
    expect(isWorkspaceManager({ isManager: 1 })).toBe(false)
  })
})

describe('team flags', () => {
  test('reads capabilities', () => {
    const team = { capabilities: { canManageTeam: true, canCreateBoard: true, canDelete: false } }
    expect(canManageTeam(team)).toBe(true)
    expect(canCreateBoardIn(team)).toBe(true)
    expect(canDeleteTeam(team)).toBe(false)
  })

  test('never infers from myRole', () => {
    expect(canManageTeam({ myRole: 'TEAM_LEADER' })).toBe(false)
    expect(canManageTeam(null)).toBe(false)
    expect(canCreateBoardIn(undefined)).toBe(false)
    expect(canDeleteTeam({})).toBe(false)
  })

  test('lists the teams a board can be created in', () => {
    const ws = { teams: [
      { id: 1, capabilities: { canCreateBoard: true } },
      { id: 2, capabilities: { canCreateBoard: false } },
      { id: 3 },
    ] }
    expect(teamsWhereBoardCanBeCreated(ws).map(t => t.id)).toEqual([1])
    expect(teamsWhereBoardCanBeCreated(null)).toEqual([])
  })
})

describe('board flags', () => {
  test('reads canEdit and canManage', () => {
    expect(canEditBoard({ canEdit: true })).toBe(true)
    expect(canManageBoard({ canManage: true })).toBe(true)
  })

  test('missing flags mean no', () => {
    expect(canEditBoard({})).toBe(false)
    expect(canEditBoard(null)).toBe(false)
    expect(canManageBoard({ canEdit: true })).toBe(false)
  })
})

describe('REASONS', () => {
  test('are plain sentences', () => {
    expect(REASONS.addPeople).toBe('Only Team Leaders and workspace managers can add people')
    expect(REASONS.deleteTeam).toBe('Only workspace managers can delete this team')
  })
})
