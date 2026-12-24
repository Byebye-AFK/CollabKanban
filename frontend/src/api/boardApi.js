import { request } from './client'

// ── Board ─────────────────────────────────────────────────────

/**
 * GET /board/{boardId}
 * Returns the full board with columns and cards.
 */
export async function getBoard(boardId) {
  return request(`/board/${boardId}`)
}

/**
 * POST /board/create
 * Every board belongs to a team. With a `teamId` the board joins that
 * team; without one the server creates a team named after the board
 * (workspace managers only), so no teamId is sent at all.
 * @param {{ name: string, workspaceId: number, teamId?: number|null, position?: number }} payload
 * @returns {Promise<{ boardId: number, name: string, teamId: number, columns: Array }>}
 */
export async function createBoard({ name, workspaceId, teamId, position = 0 } = {}) {
  const boardName = (name || '').trim()
  if (!boardName) throw new Error('Give the board a name.')
  if (workspaceId == null) throw new Error('Pick a workspace for the board.')
  return request('/board/create', {
    method: 'POST',
    body: JSON.stringify({ name: boardName, workspaceId, ...(teamId != null ? { teamId } : {}), position }),
  })
}

/**
 * DELETE /board/{boardId}
 * Removes the board and, on the server, its columns and cards.
 * Editors of the workspace may delete; a viewer is rejected with 403.
 * @param {number} boardId
 */
export async function deleteBoard(boardId) {
  if (boardId == null) throw new Error('Board is required.')
  return request(`/board/${boardId}`, { method: 'DELETE' })
}

// ── Columns ───────────────────────────────────────────────────

/**
 * POST /column/create
 * Creates a new column on the board. The type is required: the server
 * answers 400 without one.
 * @param {{ boardId: number, name: string, type: 'TODO'|'IN_PROGRESS'|'DONE', position?: number }} columnPayload
 */
export async function createColumn(columnPayload) {
  if (!columnPayload?.type) throw new Error('Say whether the column is To do, In progress or Done.')
  return request(`/column/create`, {
    method: 'POST',
    body: JSON.stringify(columnPayload),
  })
}
/**
 * PUT /column/{columnId}/type
 * Changes whether a column is To do, In progress or Done.
 * @param {number} columnId
 * @param {'TODO'|'IN_PROGRESS'|'DONE'} type
 */
export async function setColumnType(columnId, type) {
  if (!type) throw new Error('Pick a column type.')
  return request(`/column/${columnId}/type`, {
    method: 'PUT',
    body: JSON.stringify({ type }),
  })
}

/**
 * PUT /board/{boardId}/kanban-mode
 * Turns the board's Kanban limits on or off for everyone on it.
 * @param {number} boardId
 * @param {boolean} enabled
 */
export async function setKanbanMode(boardId, enabled) {
  return request(`/board/${boardId}/kanban-mode`, {
    method: 'PUT',
    body: JSON.stringify({ enabled: Boolean(enabled) }),
  })
}

export async function deleteColumn(columnId) {
  
  return request(`/column/${columnId}`, {
    method: 'DELETE',
  })
}



// ── Cards ─────────────────────────────────────────────────────

/**
 * POST /cards
 * Creates a new card in the given column.
 * @param {{ title: string, description: string, columnId: number, assignedTo: number }} payload
 */
export async function createCard(payload) {
  return request(`/card/create`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/**
 * PUT /card/move/{cardId}
 * Moves a card to a column on the same board.
 * `version` is the card version this client last saw; when sent, the server
 * answers 409 if someone else changed the card since.
 * @param {number} cardId
 * @param {number} targetColumnId
 * @param {number} position
 * @param {number} [version]
 * @param {AbortSignal} [signal]
 */
export async function moveCard(cardId, targetColumnId, position, version, signal) {
  return request(`/card/move/${cardId}`, {
    method: 'PUT',
    signal,
    body: JSON.stringify({
      targetColumnId,
      position,
      ...(version != null ? { version } : {}),
    }),
  })
}
/**
 * DELETE /cards/{cardId}
 * Permanently deletes a card.
 * @param {number} cardId
 */
export async function deleteCard(cardId) {
  return request(`/card/${cardId}`, { method: 'DELETE' })
}

/**
 * PATCH /card/{cardId}
 * Changes a card. Only the fields sent are changed; `assignedTo: null`
 * unassigns and `description: ''` clears. 409 when `version` is stale.
 * @param {number} cardId
 * @param {{ title?: string, description?: string, assignedTo?: number|null, version: number }} changes
 */
export async function updateCard(cardId, changes) {
  return request(`/card/${cardId}`, { method: 'PATCH', body: JSON.stringify(changes) })
}
