import { useRef, useState } from 'react'
import { clampRect, gridSpots, TILE } from '../components/whiteboard/geometry'
import { endOfKey, inDrawOrder, keyOf, parseKey, SHAPES, titleOf } from '../components/whiteboard/objects'
import { arrowRecord, removeKeys } from '../components/whiteboard/replay'
import { useCanvasHistory } from './useCanvasHistory'
import { useWriteTurns } from './useWriteTurns'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

const itemRecords = items => items.map(item => ({ key: keyOf('item', item.id), data: item }))
const shapeRecords = shapes => shapes.map(shape => ({ key: keyOf('shape', shape.id), data: shape }))

/**
 * What a person does on the canvas: the writes, what is said about them,
 * where new things go, and the history to undo them. `add…` and `edit…`
 * reject so the form that was used can show why; the rest report through
 * `message`. Pushing a task cannot be undone.
 */
export function useCanvasActions({ whiteboard, message, objects, centre, onPushed, onReplayed }) {
  const latest = useRef(whiteboard)
  latest.current = whiteboard
  const view = useRef(null)
  view.current = { objects, centre }
  const history = useCanvasHistory(latest, message, onReplayed)
  const writing = useRef(new Set())
  const turns = useWriteTurns(latest)
  // One bulk change at a time.
  const bulkRef = useRef(false)
  const [isBulkBusy, setBulkBusy] = useState(false)
  const setBulk = value => {
    bulkRef.current = value
    setBulkBusy(value)
  }

  /** `action`, noted while it is under way so that undo can wait for it. */
  const tracked = action => (...args) => {
    const run = action(...args)
    const quiet = run.catch(() => {})
    writing.current.add(quiet)
    quiet.then(() => writing.current.delete(quiet))
    return run
  }
  const isWriting = () => writing.current.size > 0
  const written = () => Promise.all(writing.current)

  const created = (objects, arrows = []) => history.record({ type: 'create', objects, arrows })

  /** Places in view for `count` new things, clear of what is there. */
  const spotsFor = (count, size) => {
    const solid = inDrawOrder(view.current.objects).filter(o => o.kind !== 'BOX')
    return gridSpots(count, solid, view.current.centre(), size)
  }

  const move = async (changes) => {
    const moved = changes.filter(c => Object.keys(c.after).some(k => c.after[k] !== c.before[k]))
    if (moved.length === 0) return
    const layout = { items: [], shapes: [] }
    for (const { key, after } of moved) {
      const { type, id } = parseKey(key)
      layout[`${type}s`].push(type === 'shape' ? { id, ...after } : { id, x: after.x, y: after.y })
    }
    const entry = history.record({ type: 'layout', changes: moved })
    try {
      await latest.current.move(layout)
      message.done()
    } catch (err) {
      history.forget(entry)
      message.fail(err, 'Could not move that.')
    }
  }

  const addTasks = async (names) => {
    const spots = spotsFor(names.length, TILE)
    const { items } = await latest.current.add(names.map((name, i) => ({ name, ...spots[i] })))
    created(itemRecords(items))
    message.done(`${plural(names.length, 'task')} added to the whiteboard.`)
  }

  const addCards = async (cardIds) => {
    const spots = spotsFor(cardIds.length, TILE)
    const { items } = await latest.current.addCards(cardIds.map((cardId, i) => ({ cardId, ...spots[i] })))
    created(itemRecords(items))
    message.done(`${plural(cardIds.length, 'card')} added to the whiteboard.`)
  }

  const edit = type => async (base, changes) => {
    history.record({ type: 'edit', changes: [await turns.save(type, base, changes)] })
    message.done()
  }

  const recolour = async (shapes, color) => {
    const many = shapes.length > 1
    if (many && bulkRef.current) return
    if (many) setBulk(true)
    const options = many ? { onNewest: true, refetch: false } : { onNewest: true }
    const changes = []
    try {
      for (const shape of shapes) {
        const change = await turns.save('shape', shape, { color }, options)
        if (change) changes.push(change)
      }
      message.done()
    } catch (err) {
      message.fail(err, 'Could not change the colour.')
    } finally {
      if (many) {
        setBulk(false)
        latest.current.refresh()
      }
    }
    if (changes.length > 0) history.record({ type: 'edit', changes })
  }

  /** Resolves to the new shape, or null. `at` is its centre; without it, a free spot in view. */
  const createShape = async (tool, at) => {
    const wb = latest.current
    if (wb.shapes.length >= wb.shapeLimit) {
      message.fail(null, `The whiteboard is full: it holds up to ${wb.shapeLimit} notes, text and boxes.`)
      return null
    }
    const { kind, width, height, color } = SHAPES[tool]
    const spot = at ? { x: at.x - width / 2, y: at.y - height / 2 } : spotsFor(1, { width, height })[0]
    try {
      const { shapes } = await wb.addShapes([{ kind, ...clampRect({ ...spot, width, height }), text: '', color }])
      created(shapeRecords(shapes))
      message.done(`${kind === 'BOX' ? 'Box' : kind === 'NOTE' ? 'Note' : 'Text'} added.`)
      return shapes[0]
    } catch (err) {
      message.fail(err, 'Could not add that.')
      return null
    }
  }

  const connect = async (fromKey, toKey) => {
    const wb = latest.current
    if (wb.arrows.length >= wb.arrowLimit) {
      message.fail(null, `The whiteboard is full: it holds up to ${wb.arrowLimit} arrows.`)
      return
    }
    try {
      const { arrows } = await wb.addArrows([{ from: endOfKey(fromKey), to: endOfKey(toKey) }])
      created([], arrows.map(arrowRecord))
      message.done('Arrow added.')
    } catch (err) {
      message.fail(err, 'Could not add that arrow.')
    }
  }

  const push = async (item) => {
    try {
      const result = await latest.current.push(item.id)
      if (!result) return false
      message.done(`${item.name} added to To do.`)
      // Pushing cannot be undone, so nothing may undo the task it came from.
      history.strip(keyOf('item', item.id))
      onPushed?.()
      return true
    } catch (err) {
      message.fail(err, 'Could not push that task.', item.id)
      if (err.status === 409) onPushed?.()
      return false
    }
  }

  /** What deleting `keys` would take with it, for the history. */
  const recordsOf = (keys) => {
    const wb = latest.current
    const has = (type, id) => keys.includes(keyOf(type, id))
    return {
      objects: [
        ...itemRecords(wb.items.filter(i => has('item', i.id))),
        ...shapeRecords(wb.shapes.filter(s => has('shape', s.id)).map(s => turns.newest('shape', s.id))),
      ],
      arrows: wb.arrows.map(arrowRecord).filter(a => [a.key, a.from, a.to].some(k => keys.includes(k))),
    }
  }

  const deleted = ({ objects, arrows }) => {
    if (objects.length + arrows.length > 0) history.record({ type: 'delete', objects, arrows })
  }

  /** Deletes objects and arrows together. Resolves to true when all went. */
  const remove = async (keys) => {
    const many = keys.length > 1
    if (many && bulkRef.current) return false
    if (many) setBulk(true)
    const only = many ? null : view.current.objects.get(keys[0])
    let before
    try {
      // Text still being saved belongs to what an undo brings back.
      const saving = turns.settled(keys)
      if (saving) await saving
      before = recordsOf(keys)
      await removeKeys(latest.current, keys, before.arrows)
    } catch (err) {
      const itemId = only?.type === 'item' ? only.id : undefined
      message.fail(err, 'Could not delete that.', itemId)
      const gone = Object.entries(err.removed ?? {})
        .flatMap(([list, ids]) => ids.map(id => keyOf(list.slice(0, -1), id)))
      deleted({
        objects: before.objects.filter(o => gone.includes(o.key)),
        arrows: before.arrows.filter(a => [a.key, a.from, a.to].some(k => gone.includes(k))),
      })
      return false
    } finally {
      if (many) setBulk(false)
    }
    deleted(before)
    message.done(only?.type === 'item'
      ? `${titleOf(only.data)} removed from the whiteboard.`
      : `${plural(keys.length, 'thing')} deleted.`)
    return true
  }

  const clearFinished = async () => {
    const finished = latest.current.items.filter(i => i.card?.status === 'DONE')
    const before = recordsOf(finished.map(i => keyOf('item', i.id)))
    try {
      await latest.current.clearFinished()
      deleted(before)
      message.done('Finished tasks cleared.')
      return true
    } catch (err) {
      message.fail(err, 'Could not clear finished tasks.')
      return false
    }
  }

  return {
    isBulkBusy,
    move: tracked(move),
    addTasks: tracked(addTasks),
    addCards: tracked(addCards),
    editTask: tracked(edit('item')),
    editShape: tracked(edit('shape')),
    recolour: tracked(recolour),
    createShape: tracked(createShape),
    connect: tracked(connect),
    push,
    remove: tracked(remove),
    clearFinished: tracked(clearFinished),
    undo: history.undo, redo: history.redo, canUndo: history.canUndo, canRedo: history.canRedo,
    isWriting, written,
  }
}
