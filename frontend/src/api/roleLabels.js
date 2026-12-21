// ── Role labels ──────────────────────────────────────────────
// The one place enum names become words. The enum names (TEAM_LEADER,
// MEMBER, VIEWER, MANAGER) are internal and never rendered.

export const MANAGER_LABEL = 'Manager'

const LABELS = {
  TEAM_LEADER: 'Can manage',
  MEMBER: 'Can edit',
  VIEWER: 'Can view',
  MANAGER: MANAGER_LABEL,
}

/** Words for a role enum; an unknown or missing role yields '' rather than the raw name. */
export function roleLabel(role) {
  return Object.hasOwn(LABELS, role) ? LABELS[role] : ''
}

/** The roles a team member can hold, for a select. */
export const TEAM_ROLE_OPTIONS = ['TEAM_LEADER', 'MEMBER', 'VIEWER'].map(value => ({
  value,
  label: LABELS[value],
}))

/** Default role when adding someone to a team. */
export const DEFAULT_TEAM_ROLE = 'MEMBER'

/** "Manager", or the distinct team roles the caller holds in a workspace, or a dash. */
export function accessSummary(workspace) {
  if (workspace?.isManager === true) return MANAGER_LABEL
  // Most powerful first, whatever order the teams arrive in.
  const held = new Set((workspace?.teams ?? []).map(t => t.myRole))
  const labels = TEAM_ROLE_OPTIONS.filter(o => held.has(o.value)).map(o => o.label)
  return labels.length > 0 ? labels.join(', ') : '—'
}

/** What to call the caller's access to one team. */
export function teamAccessLabel(team) {
  if (team?.isManager === true) return MANAGER_LABEL
  return roleLabel(team?.myRole)
}
