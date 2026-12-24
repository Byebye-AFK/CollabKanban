import React, { useState } from 'react'
import { vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as api from '../../../api/whiteboardApi'
import { useWhiteboard } from '../../../hooks/useWhiteboard'
import BoardCanvas from '../BoardCanvas'

/** A stateful stand-in for the server. Test files mock whiteboardApi with vi.fn()s. */
export let server
export let hook

export const person = { userId: 2, userName: 'Ben', avatarPath: null }
export const waiting = {
  id: 1, name: 'Fix login', description: 'Safari only', card: null, version: 2, createdBy: person, x: 0, y: 0,
}
export const onBoard = (id, title, status, extra = {}) => ({
  id, name: title, description: null, version: 0, createdBy: null, x: id * 300, y: 0,
  card: { cardId: id + 40, title, columnId: 3, columnName: 'Review', status }, ...extra,
})
export const note = (id, extra = {}) => ({
  id, kind: 'NOTE', x: 0, y: 300, width: 200, height: 160, text: `Note ${id}`, color: 'YELLOW', version: 0, ...extra,
})
export const arrow = (id, from, to) => ({ id, from, to })
export const itemEnd = id => ({ type: 'ITEM', id })
export const shapeEnd = id => ({ type: 'SHAPE', id })
export const conflict = message => Object.assign(new Error(message), { status: 409 })
export const deferred = () => {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const find = (list, id) => {
  const found = server[list].find(one => one.id === id)
  if (!found) throw Object.assign(new Error('Not found'), { status: 404 })
  return found
}
const drop = (list, id) => {
  find(list, id)
  server[list] = server[list].filter(one => one.id !== id)
  const type = list === 'items' ? 'ITEM' : 'SHAPE'
  if (list !== 'arrows') {
    server.arrows = server.arrows.filter(a => ![a.from, a.to].some(end => end.type === type && end.id === id))
  }
}

export function fakeServer() {
  vi.resetAllMocks()
  let nextId = 100
  server = { items: [], shapes: [], arrows: [] }
  api.getWhiteboard.mockImplementation(async () => ({
    ...structuredClone(server), limit: 200, shapeLimit: 300, arrowLimit: 500,
  }))
  const create = (list, make) => async (_, sent) => {
    const made = sent.map(one => ({ id: nextId++, ...make(one) }))
    server[list] = [...server[list], ...made]
    return { [list]: structuredClone(made) }
  }
  api.addTasks.mockImplementation(create('items', t => ({ card: null, version: 0, createdBy: null, description: null, ...t })))
  api.addCards.mockImplementation(create('items', ({ cardId, x, y }) => ({
    name: `Card ${cardId}`, version: 0, x, y,
    card: { cardId, title: `Card ${cardId}`, columnId: 1, columnName: 'Ready', status: 'TODO' },
  })))
  api.createShapes.mockImplementation(create('shapes', s => ({ text: '', version: 0, ...s })))
  api.createArrows.mockImplementation(create('arrows', a => a))
  api.saveLayout.mockImplementation(async (_, layout) => {
    for (const list of ['items', 'shapes']) {
      for (const place of layout[list]) server[list] = server[list].map(o => (o.id === place.id ? { ...o, ...place } : o))
    }
    return null
  })
  const change = list => async (id, { version, ...changes }) => {
    const current = find(list, id)
    if (version !== current.version) throw conflict('Someone else changed this')
    const saved = { ...current, ...changes, version: version + 1 }
    server[list] = server[list].map(o => (o.id === id ? saved : o))
    return structuredClone(saved)
  }
  api.updateTask.mockImplementation(change('items'))
  api.updateShape.mockImplementation(change('shapes'))
  api.deleteTask.mockImplementation(async id => drop('items', id))
  api.deleteShape.mockImplementation(async id => drop('shapes', id))
  api.deleteArrow.mockImplementation(async id => drop('arrows', id))
  api.removeFromWhiteboard.mockImplementation(async (_, gone) => {
    for (const list of ['arrows', 'items', 'shapes']) {
      for (const id of gone[list] ?? []) if (server[list].some(o => o.id === id)) drop(list, id)
    }
    return null
  })
  api.clearFinishedTasks.mockImplementation(async () => {
    server.items = server.items.filter(i => i.card?.status !== 'DONE')
  })
}

export const columns = [
  { columnId: 1, name: 'Ready', type: 'TODO', position: 1, cards: [
    { cardId: 41, title: 'Docs', description: 'Write them', version: 0 },
    { cardId: 77, title: 'Release', description: '', version: 0 },
  ] },
  { columnId: 3, name: 'Review', type: 'IN_PROGRESS', position: 2, cards: [
    { cardId: 43, title: 'Doing it', description: 'Half way', version: 1 },
  ] },
]

function Harness({ props }) {
  hook = useWhiteboard(1)
  const [open, setOpen] = useState(true)
  if (!hook.available) return null
  if (!open) return <p>closed</p>
  return <BoardCanvas whiteboard={hook} onClose={() => setOpen(false)} {...props} />
}

export async function show({ items = [waiting], shapes = [], arrows = [], canEdit = true, ...rest } = {}) {
  Object.assign(server, { items, shapes, arrows })
  const props = {
    board: { boardId: 1, columns }, canEdit, people: [], onPushed: vi.fn(), onEditCard: vi.fn().mockResolvedValue({}),
    onReloadBoard: vi.fn().mockResolvedValue({ boardId: 1, columns }), ...rest,
  }
  render(<Harness props={props} />)
  await screen.findByRole('dialog', { name: 'Whiteboard' })
  return { ...props, user: userEvent.setup() }
}

/** What a broadcast does: the server changed, and everything is fetched again. */
export const liveChange = change => act(async () => { Object.assign(server, change); await hook.refresh() })

export const object = name => screen.getByRole('group', { name })
/** Lets a throttled pointer move reach the screen. */
export const frame = () => act(() => new Promise(resolve => requestAnimationFrame(() => resolve())))

export const stage = () => screen.getByTestId('wb-stage')
export const addBox = () => screen.getByRole('textbox', { name: 'Add tasks, one per line' })

/** Where an object is drawn, in canvas units. */
export const placeOf = element => ({ x: parseFloat(element.style.left), y: parseFloat(element.style.top) })

/** The view as drawn: screen = canvas * zoom + (x, y). */
export function viewNow() {
  const [, x, y, zoom] = screen.getByTestId('wb-world').style.transform
    .match(/translate\((.+)px, (.+)px\) scale\((.+)\)/).map(Number)
  return { x, y, zoom }
}
export const screenPoint = (x, y) => {
  const view = viewNow()
  return { clientX: x * view.zoom + view.x, clientY: y * view.zoom + view.y }
}

export const pointer = (type, element, at, extra = {}) =>
  fireEvent(element, new PointerEvent(type, {
    bubbles: true, cancelable: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', ...at, ...extra,
  }))

/** Presses on `element`, moves by screen (dx, dy) and lets go. */
export function drag(element, from, dx, dy, extra) {
  pointer('pointerdown', element, from, extra)
  const to = { clientX: from.clientX + dx, clientY: from.clientY + dy }
  pointer('pointermove', element, to, extra)
  pointer('pointerup', element, to, extra)
}
export const click = (element, at = { clientX: 5, clientY: 5 }, extra) => drag(element, at, 0, 0, extra)
