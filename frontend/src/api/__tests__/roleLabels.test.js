import { describe, test, expect } from 'vitest'
import { roleLabel, TEAM_ROLE_OPTIONS, accessSummary, teamAccessLabel, MANAGER_LABEL } from '../roleLabels'

describe('roleLabel', () => {
  test('maps enums to plain labels', () => {
    expect(roleLabel('TEAM_LEADER')).toBe('Can manage')
    expect(roleLabel('MEMBER')).toBe('Can edit')
    expect(roleLabel('VIEWER')).toBe('Can view')
    expect(roleLabel('MANAGER')).toBe('Manager')
    expect(MANAGER_LABEL).toBe('Manager')
  })

  test('never leaks an unknown enum name', () => {
    expect(roleLabel('SUPERUSER')).toBe('')
    expect(roleLabel(null)).toBe('')
    expect(roleLabel(undefined)).toBe('')
  })
})

describe('TEAM_ROLE_OPTIONS', () => {
  test('offers the three team roles by label', () => {
    expect(TEAM_ROLE_OPTIONS).toEqual([
      { value: 'TEAM_LEADER', label: 'Can manage' },
      { value: 'MEMBER', label: 'Can edit' },
      { value: 'VIEWER', label: 'Can view' },
    ])
  })
})

describe('accessSummary', () => {
  test('a manager is a Manager', () => {
    expect(accessSummary({ isManager: true, teams: [{ myRole: 'MEMBER' }] })).toBe('Manager')
  })

  test('otherwise lists distinct team roles', () => {
    const ws = { isManager: false, teams: [{ myRole: 'MEMBER' }, { myRole: 'TEAM_LEADER' }, { myRole: 'MEMBER' }, { myRole: null }] }
    expect(accessSummary(ws)).toBe('Can manage, Can edit')
  })

  test('falls back to a dash with no role', () => {
    expect(accessSummary({ teams: [] })).toBe('—')
    expect(accessSummary(null)).toBe('—')
  })
})

describe('teamAccessLabel', () => {
  test('prefers manager, then team role', () => {
    expect(teamAccessLabel({ isManager: true, myRole: 'VIEWER' })).toBe('Manager')
    expect(teamAccessLabel({ isManager: false, myRole: 'VIEWER' })).toBe('Can view')
    expect(teamAccessLabel({})).toBe('')
  })
})
