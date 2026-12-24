import { arrowEnds, centreOf, TILE } from './geometry'

/**
 * Everything on the canvas as one kind of thing: `{ key, type, id, x, y,
 * width, height, name, data }`. A key is `item:3`, `shape:4` or `arrow:2`.
 */
export const keyOf = (type, id) => `${type}:${id}`
export const parseKey = key => {
  const [type, id] = key.split(':')
  return { type, id: Number(id) }
}

export const endOfKey = key => {
  const { type, id } = parseKey(key)
  return { type: type === 'item' ? 'ITEM' : 'SHAPE', id }
}
export const keyOfEnd = end => keyOf(end.type === 'ITEM' ? 'item' : 'shape', end.id)

export const titleOf = item => item.card?.title ?? item.name

const excerpt = text => {
  const line = (text ?? '').replace(/\s+/g, ' ').trim()
  return line.length > 60 ? `${line.slice(0, 60)}…` : line
}

export function nameOfShape(shape) {
  const text = excerpt(shape.text)
  if (shape.kind === 'BOX') return text ? `Box: ${text}` : 'Box'
  const kind = shape.kind === 'NOTE' ? 'Note' : 'Text'
  return text ? `${kind}: ${text}` : `Empty ${kind.toLowerCase()}`
}

/**
 * One object per piece of data, so that what has not changed is the same
 * object as before and is not drawn again.
 */
const cached = make => {
  const made = new WeakMap()
  return data => {
    if (!made.has(data)) made.set(data, make(data))
    return made.get(data)
  }
}

export const itemObject = cached(item => ({
  key: keyOf('item', item.id),
  type: 'item',
  id: item.id,
  kind: 'TASK',
  x: item.x ?? 0,
  y: item.y ?? 0,
  width: TILE.width,
  height: TILE.height,
  name: `${item.card ? 'Card' : 'Task'} ${titleOf(item)}`,
  data: item,
}))

export const shapeObject = cached(shape => ({
  key: keyOf('shape', shape.id),
  type: 'shape',
  id: shape.id,
  kind: shape.kind,
  x: shape.x,
  y: shape.y,
  width: shape.width,
  height: shape.height,
  name: nameOfShape(shape),
  data: shape,
}))

/**
 * The objects to draw, by key and in order of id. `preview` holds places of
 * things being dragged; `held` are objects being edited that may be gone,
 * which keep their place in the order.
 */
export function buildObjects({ items, shapes }, preview, held = []) {
  const all = [...items.map(itemObject), ...shapes.map(shapeObject)]
  for (const one of held) {
    if (one && !all.some(o => o.key === one.key)) all.push(one)
  }
  all.sort((a, b) => a.id - b.id)
  return new Map(all.map(o => [o.key, preview.has(o.key) ? { ...o, ...preview.get(o.key) } : o]))
}

/** Draw order, bottom first: boxes, (arrows), notes and text, tasks. */
export function layers(objects) {
  const list = [...objects.values()]
  return {
    boxes: list.filter(o => o.kind === 'BOX'),
    notes: list.filter(o => o.kind === 'NOTE' || o.kind === 'TEXT'),
    tasks: list.filter(o => o.kind === 'TASK'),
  }
}

export const inDrawOrder = objects => {
  const { boxes, notes, tasks } = layers(objects)
  return [...boxes, ...notes, ...tasks]
}

const builtArrows = new WeakMap()

/** Arrows with their lines and names, from the objects as drawn now. */
export function buildArrows(arrows, objects) {
  const built = []
  for (const arrow of arrows) {
    const from = objects.get(keyOfEnd(arrow.from))
    const to = objects.get(keyOfEnd(arrow.to))
    if (!from || !to) continue
    let one = builtArrows.get(arrow)
    if (one?.from !== from || one.to !== to) {
      const c = centreOf(from)
      one = {
        key: keyOf('arrow', arrow.id),
        id: arrow.id,
        from,
        to,
        name: `Arrow from ${from.name} to ${to.name}`,
        ends: arrowEnds(from, to) ?? { x1: c.x, y1: c.y, x2: c.x, y2: c.y },
      }
      builtArrows.set(arrow, one)
    }
    built.push(one)
  }
  return built
}

export const COLORS = ['YELLOW', 'BLUE', 'GREEN', 'PINK', 'PURPLE', 'GRAY']

/** What a tool places, and how big it starts. */
export const SHAPES = {
  note: { kind: 'NOTE', width: 200, height: 160, color: 'YELLOW' },
  text: { kind: 'TEXT', width: 200, height: 60, color: 'GRAY' },
  box: { kind: 'BOX', width: 360, height: 240, color: 'GRAY' },
}

export const placeStyle = o => ({ left: o.x, top: o.y, width: o.width, height: o.height })
