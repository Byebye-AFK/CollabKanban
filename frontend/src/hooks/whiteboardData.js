import { clampCoord, clampRect } from '../components/whiteboard/geometry'

/** What useWhiteboard holds, and the ways a write changes it. All pure. */

export const EMPTY = Object.freeze({
  boardId: null, items: [], shapes: [], arrows: [], limit: 0, shapeLimit: 0, arrowLimit: 0,
})

/** The GET answer as state, or null when the server has no canvas. */
export function read(boardId, answer) {
  if (!Array.isArray(answer?.items) || !Array.isArray(answer.shapes)) return null
  return {
    boardId,
    items: answer.items,
    shapes: answer.shapes,
    arrows: answer.arrows ?? [],
    limit: answer.limit,
    shapeLimit: answer.shapeLimit,
    arrowLimit: answer.arrowLimit,
  }
}

/** Swaps each of `changed` into `data[list]` by id, or appends it. */
export function upsert(data, list, changed) {
  const byId = new Map(changed.map(one => [one.id, one]))
  const known = new Set(data[list].map(one => one.id))
  return {
    ...data,
    [list]: [...data[list].map(one => byId.get(one.id) ?? one), ...changed.filter(one => !known.has(one.id))],
  }
}

const END_TYPE = { items: 'ITEM', shapes: 'SHAPE' }

/** Without these, and without the arrows that were attached to them. */
export function without(data, list, ids) {
  const gone = new Set(ids)
  const type = END_TYPE[list]
  const touches = end => end.type === type && gone.has(end.id)
  return {
    ...data,
    [list]: data[list].filter(one => !gone.has(one.id)),
    ...(type && { arrows: data.arrows.filter(a => !touches(a.from) && !touches(a.to)) }),
  }
}

/** `lists` of ids in groups of at most `size` ids in all. */
export function chunks(lists, size) {
  const all = ['items', 'shapes', 'arrows'].flatMap(list => (lists[list] ?? []).map(id => [list, id]))
  const groups = []
  for (let at = 0; at < all.length; at += size) {
    const group = { items: [], shapes: [], arrows: [] }
    for (const [list, id] of all.slice(at, at + size)) group[list].push(id)
    groups.push(group)
  }
  return groups
}

export const withoutAll = (data, lists) => ['items', 'shapes', 'arrows']
  .reduce((now, list) => without(now, list, lists[list]), data)

export const isFinished = item => item.card?.status === 'DONE'

export const withoutFinished = data => without(data, 'items', data.items.filter(isFinished).map(i => i.id))

/** A layout in the whole numbers and ranges the server takes. */
export const cleanLayout = ({ items = [], shapes = [] }) => ({
  items: items.map(({ id, x, y }) => ({ id, x: clampCoord(x), y: clampCoord(y) })),
  shapes: shapes.map(({ id, ...rect }) => ({ id, ...clampRect(rect) })),
})

const placed = (one, place) => (place ? { ...one, ...place, id: one.id } : one)

export function applyLayout(data, layout) {
  const find = list => new Map(layout[list].map(place => [place.id, place]))
  const items = find('items')
  const shapes = find('shapes')
  return {
    ...data,
    items: data.items.map(i => placed(i, items.get(i.id))),
    shapes: data.shapes.map(s => placed(s, shapes.get(s.id))),
  }
}

// ── Moves not yet saved ───────────────────────────────────────

export function addMoves(moves, layout, boardId, token) {
  const next = new Map(moves)
  for (const list of ['items', 'shapes']) {
    for (const place of layout[list]) next.set(`${list}:${place.id}`, { place, boardId, token })
  }
  return next
}

export const dropMoves = (moves, token) => new Map([...moves].filter(([, move]) => move.token !== token))

export function withMoves(data, moves, boardId) {
  if (moves.size === 0) return data
  const pending = list => one => {
    const move = moves.get(`${list}:${one.id}`)
    return move && move.boardId === boardId ? placed(one, move.place) : one
  }
  return { ...data, items: data.items.map(pending('items')), shapes: data.shapes.map(pending('shapes')) }
}
