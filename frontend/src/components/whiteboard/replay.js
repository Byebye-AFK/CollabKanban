import { keyOf, keyOfEnd, endOfKey, parseKey } from './objects'

/** The entry no longer fits what is there: somebody else got to it first. */
export class Outdated extends Error {}

const BATCH = 100

/**
 * Only part of an entry could be brought back: `done` is that part, `rest`
 * what is left to try again, `ids` the ids made so far.
 */
export class Partial extends Error {
  constructor(cause, ids, done, rest) {
    super(cause.message)
    Object.assign(this, { cause, ids, done, rest })
  }
}

/**
 * Removes `keys`. `arrows` are the records of those attached, so that the
 * ones the server removes with their ends are not asked for.
 */
export function removeKeys(wb, keys, arrows) {
  const gone = new Set(keys)
  const cascaded = new Set(arrows.filter(a => gone.has(a.from) || gone.has(a.to)).map(a => a.key))
  const lists = { items: [], shapes: [], arrows: [] }
  const asked = keys.filter(key => !cascaded.has(key))
  for (const key of asked) {
    const { type, id } = parseKey(key)
    lists[`${type}s`].push(id)
  }
  if (asked.length !== 1) return wb.removeMany(lists)
  const { type, id } = parseKey(asked[0])
  if (type === 'item') return wb.remove(id)
  return type === 'shape' ? wb.removeShape(id) : wb.removeArrow(id)
}

const dataOf = (wb, key) => {
  const { type, id } = parseKey(key)
  const list = type === 'item' ? wb.items : type === 'shape' ? wb.shapes : wb.arrows
  return list.find(one => one.id === id)
}

export const arrowRecord = a => ({ key: keyOf('arrow', a.id), from: keyOfEnd(a.from), to: keyOfEnd(a.to) })

/** What must not have changed for an object to be safely removed. */
const contentOf = data => (data.kind
  ? [data.text ?? '', data.color]
  : data.card ? ['card', data.card.cardId] : ['task', data.name, data.description ?? ''])

const sameValues = (current, expected) =>
  Object.entries(expected).every(([name, value]) => (current[name] ?? '') === (value ?? ''))

function expect(isAsExpected) {
  if (!isAsExpected) throw new Outdated()
}

async function replayLayout(wb, entry, isUndo) {
  const layout = { items: [], shapes: [] }
  for (const change of entry.changes) {
    const current = dataOf(wb, change.key)
    if (!current) continue
    const { type, id } = parseKey(change.key)
    const [from, to] = isUndo ? [change.after, change.before] : [change.before, change.after]
    const { width, height, ...at } = from
    expect(sameValues(current, type === 'shape' ? from : at))
    layout[`${type}s`].push(type === 'shape' ? { id, ...to } : { id, x: to.x, y: to.y })
  }
  expect(layout.items.length + layout.shapes.length > 0)
  await wb.move(layout)
  return { ids: new Map(), keys: entry.changes.map(c => c.key) }
}

async function replayEdit(wb, entry, isUndo) {
  const steps = entry.changes.map(change => {
    const current = dataOf(wb, change.key)
    const [from, to] = isUndo ? [change.after, change.before] : [change.before, change.after]
    expect(current && sameValues(current, from))
    return { ...parseKey(change.key), values: { ...to, version: current.version } }
  })
  const options = steps.length > 1 ? { refetch: false } : undefined
  for (const { type, id, values } of steps) {
    await (type === 'item' ? wb.update(id, values) : wb.updateShape(id, values, options))
  }
  if (options) wb.refresh()
  return { ids: new Map(), keys: entry.changes.map(c => c.key) }
}

async function removeAgain(wb, entry) {
  const gone = new Set(entry.objects.map(o => o.key))
  for (const { key, data } of entry.objects) {
    const current = dataOf(wb, key)
    expect(current && String(contentOf(current)) === String(contentOf(data)))
  }
  const listed = new Set(entry.arrows.map(a => a.key))
  const arrows = wb.arrows.map(arrowRecord)
    .filter(a => listed.has(a.key) || gone.has(a.from) || gone.has(a.to))
  expect(entry.objects.length > 0 || arrows.length > 0)
  // Arrows not on the objects are removed by themselves; the rest go with them.
  await removeKeys(wb, [...gone, ...arrows.map(a => a.key)], arrows)
  // Remembered, so that bringing the objects back brings these too.
  return { ids: new Map(), keys: [], arrows }
}

async function createAgain(wb, entry) {
  const ids = new Map()
  try {
    await createObjects(wb, entry, ids)
    await createArrows(wb, entry, ids)
  } catch (err) {
    // A refusal before anything was made will not get better by trying again.
    if (err instanceof Outdated || (ids.size === 0 && err.status >= 400 && err.status < 500)) throw err
    const part = made => ({
      objects: entry.objects.filter(o => ids.has(o.key) === made),
      arrows: entry.arrows.filter(a => ids.has(a.key) === made),
    })
    throw new Partial(err, ids, part(true), part(false))
  }
  return { ids, keys: [...ids.values()] }
}

async function createObjects(wb, entry, ids) {
  const create = async (objects, type, send, body) => {
    for (let at = 0; at < objects.length; at += BATCH) {
      const batch = objects.slice(at, at + BATCH)
      const made = (await send(batch.map(body)))[`${type}s`]
      batch.forEach((o, i) => ids.set(o.key, keyOf(type, made[i].id)))
    }
  }
  const of = test => entry.objects.filter(o => test(o.data))
  await create(of(d => d.card), 'item', wb.addCards, ({ data }) => ({ cardId: data.card.cardId, x: data.x, y: data.y }))
  await create(of(d => !d.card && !d.kind), 'item', wb.add, ({ data }) => ({
    name: data.name, ...(data.description && { description: data.description }), x: data.x, y: data.y,
  }))
  await create(of(d => d.kind), 'shape', wb.addShapes, ({ data: { kind, x, y, width, height, text, color } }) => (
    { kind, x, y, width, height, text: text ?? '', color }
  ))
}

async function createArrows(wb, entry, ids) {
  const exists = key => ids.has(key) || Boolean(dataOf(wb, key))
  const arrows = entry.arrows.filter(a => exists(a.from) && exists(a.to))
  expect(entry.objects.length > 0 || arrows.length > 0)
  const end = key => endOfKey(ids.get(key) ?? key)
  for (let at = 0; at < arrows.length; at += BATCH) {
    const batch = arrows.slice(at, at + BATCH)
    const { arrows: made } = await wb.addArrows(batch.map(a => ({ from: end(a.from), to: end(a.to) })))
    batch.forEach((a, i) => ids.set(a.key, keyOf('arrow', made[i].id)))
  }
}

/**
 * Does one entry backwards (`isUndo`) or forwards again, against `wb`, what
 * useWhiteboard returns. Resolves to the ids that changed, the keys to
 * select and, after a removal, the arrows that went with it.
 */
export function replay(wb, entry, isUndo) {
  if (entry.type === 'layout') return replayLayout(wb, entry, isUndo)
  if (entry.type === 'edit') return replayEdit(wb, entry, isUndo)
  const isRemoval = (entry.type === 'create') === isUndo
  return isRemoval ? removeAgain(wb, entry) : createAgain(wb, entry)
}
