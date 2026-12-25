import { beforeEach, describe, expect, test, vi } from 'vitest'

vi.mock('../../../api/whiteboardApi', async importOriginal => {
  const real = await importOriginal()
  return Object.fromEntries(Object.entries(real).map(([name, value]) =>
    [name, /^(parse|tasks|clean)|^MAX/.test(name) ? value : vi.fn()]))
})

const { drawn } = vi.hoisted(() => ({ drawn: [] }))
// Both are drawn exactly when their tile or arrow is, so they count renders.
vi.mock('../../Avatar', () => ({ default: ({ name }) => { drawn.push(name); return null } }))
vi.mock('../ArrowLines', () => ({ default: ({ ends }) => { drawn.push(`arrow ${Math.round(ends.x1)}`); return null } }))

import { arrow, drag, fakeServer, frame, itemEnd, note, object, pointer, screenPoint, shapeEnd, show, stage, waiting } from './harness'

beforeEach(fakeServer)

const by = userName => ({ userId: 2, userName, avatarPath: null })
const scene = {
  items: [
    { ...waiting, createdBy: by('one') },
    { ...waiting, id: 2, name: 'Two', x: 400, createdBy: by('two') },
    { ...waiting, id: 3, name: 'Three', x: 800, createdBy: by('three') },
  ],
  shapes: [note(5, { x: 0 }), note(6, { x: 900 })],
  arrows: [arrow(9, itemEnd(1), shapeEnd(5)), arrow(10, itemEnd(3), shapeEnd(6))],
}

describe('rendering', () => {
  test('panning draws no tile and no arrow again', async () => {
    await show(scene)
    drawn.length = 0
    drag(stage(), { clientX: 5, clientY: 5 }, 60, 40)
    await frame()
    expect(drawn).toEqual([])
  })

  test('dragging one tile draws only it and its arrow again', async () => {
    await show(scene)
    const tile = object('Task Fix login')
    const from = screenPoint(10, 10)
    pointer('pointerdown', tile, from)
    drawn.length = 0
    pointer('pointermove', tile, { clientX: from.clientX + 40, clientY: from.clientY + 40 })
    await frame()
    pointer('pointermove', tile, { clientX: from.clientX + 80, clientY: from.clientY + 80 })
    await frame()
    expect(drawn.filter(n => !n.startsWith('arrow'))).toEqual(['one', 'one'])
    expect(drawn.filter(n => n.startsWith('arrow'))).toHaveLength(2)
  })
})
