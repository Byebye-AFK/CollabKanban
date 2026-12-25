import { afterEach, describe, expect, test, vi } from 'vitest'
import {
  addCards, addTasks, clearFinishedTasks, createArrows, createShapes, deleteArrow, deleteShape, deleteTask,
  getWhiteboard, parseTasks, pushTask, removeFromWhiteboard, saveLayout, tasksProblem, updateShape, updateTask,
} from '../whiteboardApi'
import { updateCard } from '../boardApi'
import { assignablePeople } from '../teamsApi'

afterEach(() => { vi.unstubAllGlobals() })

describe('parseTasks', () => {
  test('one task per non-empty line, without bullets, numbers or checkboxes', () => {
    const text = '- Fix login\r\n* Write docs\n\n• Ship it\n1. Book room\n12) Call Ben\n- [ ] Tidy up\n[x] Done already\n☐ Buy milk\n   \n-\n'
    expect(parseTasks(text)).toEqual([
      'Fix login', 'Write docs', 'Ship it', 'Book room', 'Call Ben', 'Tidy up', 'Done already', 'Buy milk',
    ])
  })

  test('leaves text that only looks like a marker alone', () => {
    expect(parseTasks('-5 degrees\n[API] rate limit\n2024 plan\nv1.2 release')).toEqual([
      '-5 degrees', '[API] rate limit', '2024 plan', 'v1.2 release',
    ])
  })

  test('says why too many or too long tasks cannot be sent', () => {
    expect(tasksProblem(Array(100).fill('a'))).toBeNull()
    expect(tasksProblem(Array(101).fill('a'))).toBe('You can add up to 100 tasks at a time. This has 101.')
    expect(tasksProblem(['a'.repeat(255)])).toBeNull()
    expect(tasksProblem(['ok', 'a'.repeat(256)])).toMatch(/^Task 2 is longer than 255 characters/)
    expect(tasksProblem(['a'.repeat(256)])).toMatch(/^This task is longer/)
  })
})

test('the requests follow the contract', async () => {
  const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }))
  vi.stubGlobal('fetch', fetch)
  await getWhiteboard(5)
  await addTasks(5, [{ name: 'A' }])
  await updateTask(3, { name: 'B', version: 1 })
  await deleteTask(3)
  await pushTask(3)
  await clearFinishedTasks(5)
  await updateCard(9, { assignedTo: null, version: 2 })

  expect(fetch.mock.calls.map(([url, o]) => [o.method, url.replace(/^https?:\/\/[^/]+/, ''), o.body])).toEqual([
    ['GET', '/board/5/whiteboard', undefined],
    ['POST', '/board/5/whiteboard', '{"tasks":[{"name":"A"}]}'],
    ['PATCH', '/whiteboard/3', '{"name":"B","version":1}'],
    ['DELETE', '/whiteboard/3', undefined],
    ['POST', '/whiteboard/3/push', undefined],
    ['DELETE', '/board/5/whiteboard/finished', undefined],
    ['PATCH', '/card/9', '{"assignedTo":null,"version":2}'],
  ])
})

test('the canvas requests follow the contract', async () => {
  const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }))
  vi.stubGlobal('fetch', fetch)
  await addCards(5, [{ cardId: 1, x: 2, y: 3 }])
  await saveLayout(5, { items: [{ id: 1, x: 0, y: 0 }], shapes: [] })
  await createShapes(5, [{ kind: 'BOX' }])
  await updateShape(7, { text: 'a', version: 1 })
  await deleteShape(7)
  await createArrows(5, [{ from: { type: 'ITEM', id: 1 }, to: { type: 'SHAPE', id: 7 } }])
  await deleteArrow(9)
  await removeFromWhiteboard(5, { items: [1], shapes: [], arrows: [9] })

  expect(fetch.mock.calls.map(([url, o]) => [o.method, url.replace(/^https?:\/\/[^/]+/, ''), o.body])).toEqual([
    ['POST', '/board/5/whiteboard/cards', '{"cards":[{"cardId":1,"x":2,"y":3}]}'],
    ['PATCH', '/board/5/whiteboard/layout', '{"items":[{"id":1,"x":0,"y":0}],"shapes":[]}'],
    ['POST', '/board/5/whiteboard/shapes', '{"shapes":[{"kind":"BOX"}]}'],
    ['PATCH', '/whiteboard/shapes/7', '{"text":"a","version":1}'],
    ['DELETE', '/whiteboard/shapes/7', undefined],
    ['POST', '/board/5/whiteboard/arrows', '{"arrows":[{"from":{"type":"ITEM","id":1},"to":{"type":"SHAPE","id":7}}]}'],
    ['DELETE', '/whiteboard/arrows/9', undefined],
    ['POST', '/board/5/whiteboard/remove', '{"items":[1],"shapes":[],"arrows":[9]}'],
  ])
})

test('who can be assigned: team members and managers, once each, by name', () => {
  const ben = { userId: 2, name: 'Ben' }
  const ana = { userId: 1, name: 'Ana' }
  const unknown = { userId: null, name: 'Ghost' }
  expect(assignablePeople({ members: [ben, unknown] }, { managers: [ana, ben] })).toEqual([ana, ben])
  expect(assignablePeople(null, null)).toEqual([])
})

test('tabs and other control characters become single spaces', () => {
  expect(parseTasks('Fix login\tBen\t\tToday\n-\tShip it\nA\u0000\u007Fb')).toEqual(['Fix login Ben Today', 'Ship it', 'A b'])
})
