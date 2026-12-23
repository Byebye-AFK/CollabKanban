import { request } from './client'

// ── Whiteboard ────────────────────────────────────────────────
// One shared list of tasks per board. Pushing a task makes a card in
// the To do column. Older servers have none of this and answer 404.

/** @returns {Promise<{ items: Array, limit: number }>} items in order */
export function getWhiteboard(boardId) {
  return request(`/board/${boardId}/whiteboard`)
}

/**
 * Adds 1 to 100 tasks, all or nothing.
 * @param {number} boardId
 * @param {{ name: string, description?: string }[]} tasks
 */
export function addTasks(boardId, tasks) {
  return request(`/board/${boardId}/whiteboard`, { method: 'POST', body: { tasks } })
}

/** @param {{ name?: string, description?: string, position?: number, version: number }} changes */
export function updateTask(id, changes) {
  return request(`/whiteboard/${id}`, { method: 'PATCH', body: changes })
}

export function deleteTask(id) {
  return request(`/whiteboard/${id}`, { method: 'DELETE' })
}

export function pushTask(id) {
  return request(`/whiteboard/${id}/push`, { method: 'POST' })
}

/** Takes every finished task off the whiteboard; their cards stay. */
export function clearFinishedTasks(boardId) {
  return request(`/board/${boardId}/whiteboard/finished`, { method: 'DELETE' })
}

// ── Pasted text ───────────────────────────────────────────────

export const MAX_TASKS = 100
export const MAX_NAME = 255
export const MAX_DESCRIPTION = 2000

// What a list copied from elsewhere puts in front of each line.
const BULLET = /^(?:[-*•]|\d{1,3}[.)])(?:\s+|$)/
const CHECKBOX = /^(?:\[[ xX✓]?\]|[☐☑☒])\s*/

// Tabs from spreadsheet rows and the like, which the server refuses in names.
const CONTROLS = /\s*\p{Cc}[\s\p{Cc}]*/gu

/** A name or title as it may be sent: control characters become single spaces. */
export function cleanLine(text) {
  return String(text ?? '').replace(CONTROLS, ' ').trim()
}

/** One task name per non-empty line, without bullets, numbers or checkboxes. */
export function parseTasks(text) {
  return String(text ?? '')
    .split(/\r\n|\r|\n/)
    .map(line => cleanLine(line).replace(BULLET, '').replace(CHECKBOX, '').trim())
    .filter(Boolean)
}

/** Why these names cannot be sent in one go, or null when they can. */
export function tasksProblem(names) {
  if (names.length > MAX_TASKS) {
    return `You can add up to ${MAX_TASKS} tasks at a time. This has ${names.length}.`
  }
  const long = names.findIndex(name => name.length > MAX_NAME)
  if (long === -1) return null
  const which = names.length === 1 ? 'This task' : `Task ${long + 1}`
  return `${which} is longer than ${MAX_NAME} characters. Shorten it and try again.`
}
