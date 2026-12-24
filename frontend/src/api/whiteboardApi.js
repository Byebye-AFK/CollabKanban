import { request } from './client'

// ── Whiteboard ────────────────────────────────────────────────
// One shared canvas per board: tasks (and cards placed there), notes,
// text, boxes and the arrows between them. Pushing a task makes a card
// in the To do column. An older server answers without `shapes`, or 404.

/** @returns {Promise<{ items, limit, shapes, arrows, shapeLimit, arrowLimit }>} items in order */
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

/** Places 1 to 100 of the board's cards, all or nothing. `cards`: {cardId, x, y}. */
export function addCards(boardId, cards) {
  return request(`/board/${boardId}/whiteboard/cards`, { method: 'POST', body: { cards } })
}

/** Where things now are: `{ items: {id,x,y}[], shapes: {id,x,y,width,height}[] }`. Last write wins. */
export function saveLayout(boardId, layout, signal) {
  return request(`/board/${boardId}/whiteboard/layout`, { method: 'PATCH', body: layout, signal })
}

/**
 * Removes many at once: `{ items, shapes, arrows }` of ids, 1000 in all at
 * most. Arrows of a removed thing go with it; cards stay.
 */
export function removeFromWhiteboard(boardId, gone) {
  return request(`/board/${boardId}/whiteboard/remove`, { method: 'POST', body: gone })
}

/** 1 to 100 of `{ kind, x, y, width, height, text?, color? }`. */
export function createShapes(boardId, shapes) {
  return request(`/board/${boardId}/whiteboard/shapes`, { method: 'POST', body: { shapes } })
}

/** @param {{ text?: string, color?: string, version?: number }} changes */
export function updateShape(id, changes) {
  return request(`/whiteboard/shapes/${id}`, { method: 'PATCH', body: changes })
}

export function deleteShape(id) {
  return request(`/whiteboard/shapes/${id}`, { method: 'DELETE' })
}

/** 1 to 100 of `{ from: {type,id}, to: {type,id} }`; type is ITEM or SHAPE. */
export function createArrows(boardId, arrows) {
  return request(`/board/${boardId}/whiteboard/arrows`, { method: 'POST', body: { arrows } })
}

export function deleteArrow(id) {
  return request(`/whiteboard/arrows/${id}`, { method: 'DELETE' })
}

// ── Pasted text ───────────────────────────────────────────────

export const MAX_TASKS = 100
export const MAX_NAME = 255
export const MAX_DESCRIPTION = 2000
export const MAX_TEXT = 2000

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
