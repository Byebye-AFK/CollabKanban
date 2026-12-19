// ── Column status ────────────────────────────────────────────
// Every new column is given a type by whoever makes it: To do, In
// progress or Done (COLUMN_TYPE). The type decides the column's status
// icon, its view, and which Kanban limit it counts towards.
//
// Columns made before types existed have none. For those only, the
// status is still read from the column name, as it used to be. Names are compared after folding case,
// dashes and underscores; anything unrecognised is plain to-do work, so
// a custom column still renders as an ordinary open column.

export const STATUS = Object.freeze({
  BACKLOG: 'backlog',
  TODO: 'todo',
  STARTED: 'started',
  DONE: 'done',
  CANCELED: 'canceled',
})

const NAMES = {
  [STATUS.BACKLOG]: ['backlog', 'icebox', 'someday', 'inbox'],
  [STATUS.TODO]: ['todo', 'to do', 'planned', 'next', 'up next', 'ready'],
  [STATUS.STARTED]: ['in progress', 'doing', 'started', 'wip', 'in review', 'review', 'testing', 'qa'],
  [STATUS.DONE]: ['done', 'complete', 'completed', 'shipped'],
  [STATUS.CANCELED]: ['canceled', 'cancelled', 'duplicate', 'wont do', 'wont fix', 'archived'],
}

function normalise(name) {
  return (name || '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The status a column's name stands for.
 * @param {string} name
 * @returns {string} one of STATUS
 */
export function columnStatus(name) {
  const key = normalise(name)
  const match = Object.entries(NAMES).find(([, names]) => names.includes(key))
  return match ? match[0] : STATUS.TODO
}

// ── Column types ─────────────────────────────────────────────
// Mirrors the server's ColumnType enum.

export const COLUMN_TYPE = Object.freeze({
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  DONE: 'DONE',
})

export const COLUMN_TYPES = [
  { id: COLUMN_TYPE.TODO, label: 'To do', status: STATUS.TODO },
  { id: COLUMN_TYPE.IN_PROGRESS, label: 'In progress', status: STATUS.STARTED },
  { id: COLUMN_TYPE.DONE, label: 'Done', status: STATUS.DONE },
]

const TYPE_STATUS = Object.fromEntries(COLUMN_TYPES.map(t => [t.id, t.status]))

/** The label for a column type, or null when the column has none. */
export function columnTypeLabel(type) {
  return COLUMN_TYPES.find(t => t.id === type)?.label ?? null
}

/** Whether a value is one of the three column types. */
export function isColumnType(type) {
  return Object.prototype.hasOwnProperty.call(TYPE_STATUS, type)
}

/**
 * The status a column shows: from its type when it has one, otherwise
 * (an older, untyped column) read from its name.
 */
export function statusOf(column) {
  return TYPE_STATUS[column?.type] ?? columnStatus(column?.name)
}

/**
 * The type a column name most likely means, for pre-filling the type
 * when a suggested name is picked. Backlog work is still to do; canceled
 * work is finished.
 */
export function guessColumnType(name) {
  switch (columnStatus(name)) {
    case STATUS.STARTED: return COLUMN_TYPE.IN_PROGRESS
    case STATUS.DONE:
    case STATUS.CANCELED: return COLUMN_TYPE.DONE
    default: return COLUMN_TYPE.TODO
  }
}

// ── Kanban rules ─────────────────────────────────────────────
// With Kanban mode on, the cards across every To do column may not
// exceed the team size, and the cards across every In progress column
// may not exceed half of it (rounded up). The server sends both limits
// with the board; Done columns have none.

/** Half the team, rounded up, as the server computes it. */
export function inProgressLimitFor(teamSize) {
  const size = Math.max(Number(teamSize) || 0, 0)
  return Math.ceil(size / 2)
}

/**
 * Card totals per limited type, measured against the board's limits.
 * Every column counts, hidden or not; untyped columns count towards
 * nothing until they are given a type.
 *
 * @param {Array} columns all of the board's columns
 * @param {{ todoLimit?: number, inProgressLimit?: number, teamSize?: number }} board
 * @returns {{ TODO: {count, limit, over}, IN_PROGRESS: {count, limit, over} }}
 */
export function kanbanUsage(columns, board) {
  const teamSize = Number(board?.teamSize) || 0
  const limits = {
    [COLUMN_TYPE.TODO]: board?.todoLimit ?? teamSize,
    [COLUMN_TYPE.IN_PROGRESS]: board?.inProgressLimit ?? inProgressLimitFor(teamSize),
  }
  const counts = { [COLUMN_TYPE.TODO]: 0, [COLUMN_TYPE.IN_PROGRESS]: 0 }
  for (const col of Array.isArray(columns) ? columns : []) {
    if (col?.type in counts) counts[col.type] += (col.cards ?? []).length
  }
  return Object.fromEntries(Object.keys(counts).map(type => [
    type,
    { count: counts[type], limit: limits[type], over: counts[type] > limits[type] },
  ]))
}

/**
 * The warning for one column, or null when it is within the rules (or
 * Kanban mode is off, or the column's type has no limit).
 */
export function kanbanWarning(column, usage, teamSize) {
  const entry = usage?.[column?.type]
  if (!entry?.over) return null
  const label = columnTypeLabel(column.type)
  const team = `team of ${teamSize}`
  return `Kanban limit exceeded: ${entry.count} cards across all ${label} columns, ` +
    `limit is ${entry.limit} (${team}).`
}

// ── Card keys ────────────────────────────────────────────────
// Linear-style "PR-128" identifiers. The prefix is derived from the
// board name on every render rather than stored, so renaming a board
// renames its keys with it.

const FALLBACK_PREFIX = 'CK'
const PREFIX_LENGTH = 3

/** Up to three capitals: word initials, or the start of a single word. */
export function boardPrefix(name) {
  const words = (name || '').split(/\s+/).filter(w => /^[a-z]/i.test(w))
  if (words.length === 0) return FALLBACK_PREFIX
  const prefix = words.length === 1
    ? words[0].replace(/[^a-z]/gi, '').slice(0, PREFIX_LENGTH)
    : words.slice(0, PREFIX_LENGTH).map(w => w[0]).join('')
  return prefix.toUpperCase()
}

/**
 * The key shown on a card. An optimistic card still carries a temporary
 * string id, so it shows a placeholder until the server numbers it.
 */
export function cardKey(boardName, cardId) {
  const number = Number.isInteger(cardId) ? cardId : '…'
  return `${boardPrefix(boardName)}-${number}`
}

// ── Board views ──────────────────────────────────────────────

export const BOARD_VIEWS = [
  { id: 'all', label: 'All cards' },
  { id: 'active', label: 'Active' },
  { id: 'backlog', label: 'Backlog' },
]

const VIEW_STATUSES = {
  active: [STATUS.TODO, STATUS.STARTED],
  backlog: [STATUS.BACKLOG],
}

/**
 * The columns a view shows, in board order. Unknown views show
 * everything rather than an empty board.
 */
export function filterColumnsByView(columns, view) {
  const list = Array.isArray(columns) ? columns : []
  const statuses = VIEW_STATUSES[view]
  if (!statuses) return [...list]
  return list.filter(col => statuses.includes(statusOf(col)))
}
