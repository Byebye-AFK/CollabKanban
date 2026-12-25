import { beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'

vi.mock('../../../api/whiteboardApi', async importOriginal => {
  const real = await importOriginal()
  return Object.fromEntries(Object.entries(real).map(([name, value]) =>
    [name, /^(parse|tasks|clean)|^MAX/.test(name) ? value : vi.fn()]))
})

import * as api from '../../../api/whiteboardApi'
import {
  addBox, arrow, click, deferred, drag, fakeServer, itemEnd, liveChange, note, object, placeOf, pointer, screenPoint, server,
  shapeEnd, show, stage, viewNow, waiting,
} from './harness'

beforeEach(fakeServer)

const button = name => screen.getByRole('button', { name })
const textbox = () => screen.getByRole('textbox', { name: 'Text' })
const box = (id, extra) => note(id, { kind: 'BOX', text: '', color: 'GRAY', ...extra })
const arrowNamed = name => screen.getByRole('button', { name })

describe('placing', () => {
  test('a tap places a note there and opens it for typing', async () => {
    const { user } = await show({ items: [] })
    await user.click(button('Note'))
    await act(async () => click(stage(), screenPoint(500, 400)))

    expect(api.createShapes).toHaveBeenCalledWith(1, [
      { kind: 'NOTE', x: 400, y: 320, width: 200, height: 160, text: '', color: 'YELLOW' },
    ])
    expect(textbox()).toHaveFocus()
    expect(textbox()).toHaveAttribute('maxlength', '2000')
    expect(button('Select')).toHaveAttribute('aria-pressed', 'true')
  })

  test('the keyboard places near the middle of the view, clear of what is there', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.click(button('Box'))
    act(() => stage().focus())
    await user.keyboard('{Enter}')
    const [made] = api.createShapes.mock.calls[0][1]
    expect(made).toMatchObject({ kind: 'BOX', width: 360, height: 240, color: 'GRAY' })
    expect(screen.queryByRole('textbox', { name: 'Text' })).not.toBeInTheDocument()
  })

  test('a full whiteboard is explained without asking the server', async () => {
    const shapes = Array.from({ length: 300 }, (_, i) => note(i + 1))
    const { user } = await show({ items: [], shapes })
    await user.click(button('Note'))
    act(() => stage().focus())
    await user.keyboard('{Enter}')
    expect(api.createShapes).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('up to 300 notes, text and boxes')
  })
})

describe('text', () => {
  const edit = async (user, name) => {
    await user.dblClick(object(name))
    return textbox()
  }

  test('double-click or Enter edits; leaving saves with the version', async () => {
    const { user } = await show({ shapes: [note(5)] })
    const field = await edit(user, 'Note: Note 5')
    await user.clear(field)
    await user.type(field, 'Line one{Enter}two')
    await user.click(addBox())

    expect(api.updateShape).toHaveBeenCalledWith(5, { text: 'Line one\ntwo', version: 0 })
    expect(screen.queryByRole('textbox', { name: 'Text' })).not.toBeInTheDocument()
    act(() => object('Note: Line one two').focus())
    await user.keyboard('{Enter}')
    expect(textbox()).toHaveValue('Line one\ntwo')
  })

  test('a live refetch keeps the open editor, its text and focus, even when the note is removed', async () => {
    const { user } = await show({ shapes: [note(5)] })
    const field = await edit(user, 'Note: Note 5')
    await user.type(field, ' mine')
    await liveChange({ shapes: [note(5, { text: 'Theirs', version: 1 }), note(6)] })
    expect(field).toHaveValue('Note 5 mine')
    expect(field).toHaveFocus()

    await liveChange({ shapes: [] })
    expect(field).toHaveValue('Note 5 mine')
    expect(field).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent('Someone else removed this.')
  })

  test('a conflict keeps the text and can load the latest', async () => {
    const { user } = await show({ shapes: [note(5)] })
    const field = await edit(user, 'Note: Note 5')
    server.shapes = [note(5, { text: 'Theirs', version: 1 })]
    await user.type(field, ' mine{Control>}{Enter}{/Control}')
    await liveChange({})

    expect(screen.getByRole('alert')).toHaveTextContent('Someone else changed this')
    expect(field).toHaveValue('Note 5 mine')
    await user.click(button('Load the latest'))
    expect(textbox()).toHaveValue('Theirs')
  })

  test('the six colours', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.click(object('Note: Note 5'))
    for (const colour of ['Yellow', 'Blue', 'Green', 'Pink', 'Purple', 'Gray']) expect(button(colour)).toBeInTheDocument()
    await user.click(button('Blue'))
    expect(api.updateShape).toHaveBeenCalledWith(5, { color: 'BLUE', version: 0 })
    expect(object('Note: Note 5')).toHaveClass('c-blue')
    expect(button('Blue')).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('resizing and deleting', () => {
  test('a corner handle resizes and saves once', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.click(object('Note: Note 5'))
    const handle = object('Note: Note 5').querySelector('[data-handle="se"]')
    await act(async () => drag(handle, screenPoint(200, 460), 100, 50))

    expect(api.saveLayout).toHaveBeenCalledTimes(1)
    const [saved] = api.saveLayout.mock.calls[0][1].shapes
    expect(saved).toMatchObject({ id: 5, x: 0, y: 300 })
    expect(saved.width).toBeGreaterThan(200)
    expect(saved.height).toBeGreaterThan(160)
  })

  test('the Delete button and key', async () => {
    const { user } = await show({ shapes: [note(5), note(6, { x: 400 })] })
    await user.click(object('Note: Note 5'))
    await user.click(button('Delete selection'))
    expect(api.deleteShape).toHaveBeenCalledWith(5)
    await user.click(object('Note: Note 6'))
    await user.keyboard('{Backspace}')
    expect(api.deleteShape).toHaveBeenCalledWith(6)
  })
})

describe('arrows', () => {
  const two = { shapes: [note(5, { x: 600, y: 0 }), box(6, { x: 0, y: 400, width: 100, height: 100 })] }

  test('dragged from one object to another', async () => {
    const { user } = await show(two)
    await user.click(button('Arrow'))
    const from = screenPoint(10, 10)
    const to = screenPoint(650, 20)
    await act(async () => drag(object('Task Fix login'), from, to.clientX - from.clientX, to.clientY - from.clientY))

    expect(api.createArrows).toHaveBeenCalledWith(1, [{ from: itemEnd(1), to: shapeEnd(5) }])
    expect(arrowNamed('Arrow from Task Fix login to Note: Note 5')).toBeInTheDocument()
  })

  test('or clicked, one then the other, or chosen with Enter', async () => {
    const { user } = await show(two)
    await user.click(button('Arrow'))
    await user.click(object('Box'))
    await act(async () => click(object('Note: Note 5'), screenPoint(650, 20)))
    expect(api.createArrows).toHaveBeenCalledWith(1, [{ from: shapeEnd(6), to: shapeEnd(5) }])

    await user.click(button('Arrow'))
    act(() => object('Note: Note 5').focus())
    await user.keyboard('{Enter}')
    act(() => object('Task Fix login').focus())
    await user.keyboard('{Enter}')
    expect(api.createArrows).toHaveBeenLastCalledWith(1, [{ from: shapeEnd(5), to: itemEnd(1) }])
  })

  test('follow a drag live, can be selected and deleted, and are drawn above boxes and below notes', async () => {
    const { user } = await show({ ...two, arrows: [arrow(9, itemEnd(1), shapeEnd(5))] })
    const link = arrowNamed('Arrow from Task Fix login to Note: Note 5')
    const line = () => link.querySelector('.wb-arrow-line').getAttribute('y1')
    const before = line()
    const tile = object('Task Fix login')
    const from = screenPoint(10, 10)
    pointer('pointerdown', tile, from)
    pointer('pointermove', tile, { clientX: from.clientX, clientY: from.clientY + 90 })
    expect(line()).not.toBe(before)
    pointer('pointercancel', tile, from)
    expect(line()).toBe(before)

    const order = [object('Box'), link, object('Note: Note 5'), object('Task Fix login')]
    order.slice(1).forEach((el, i) => expect(order[i].compareDocumentPosition(el) & 4).toBeTruthy())

    act(() => link.focus())
    await user.keyboard('{Delete}')
    expect(api.deleteArrow).toHaveBeenCalledWith(9)
    expect(screen.queryByRole('button', { name: /^Arrow from/ })).not.toBeInTheDocument()
  })

  test('a refused arrow is explained', async () => {
    api.createArrows.mockRejectedValue(Object.assign(new Error('Those two are already connected'), { status: 409 }))
    const { user } = await show(two)
    await user.click(button('Arrow'))
    await user.click(object('Box'))
    await act(async () => click(object('Note: Note 5'), screenPoint(650, 20)))
    expect(screen.getByRole('alert')).toHaveTextContent('already connected')
  })

  test('a dragged shape keeps its place in the view while moving', async () => {
    await show({ items: [], shapes: [note(5)] })
    await act(async () => drag(object('Note: Note 5'), screenPoint(10, 310), 50, 0))
    expect(placeOf(object('Note: Note 5')).x).toBeGreaterThan(0)
    expect(api.saveLayout.mock.calls[0][1].items).toEqual([])
  })
})

describe('a viewer', () => {
  test('pans, zooms and opens cards, with no editing tools', async () => {
    const card = { ...waiting, id: 2, x: 300, card: { cardId: 41, title: 'Docs', status: 'TODO' } }
    const { user } = await show({ items: [waiting, card], shapes: [note(5)], canEdit: false })

    expect(screen.queryByRole('toolbar')).not.toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.textContent))
      .toEqual(['Close', 'Open card Docs', 'Zoom out', 'Zoom in', 'Fit'])
    await user.dblClick(object('Note: Note 5'))
    expect(screen.getByRole('dialog', { name: 'Note details' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    act(() => object('Note: Note 5').focus())
    await user.keyboard('{Delete}{ArrowRight}')
    await act(async () => drag(object('Task Fix login'), screenPoint(10, 10), 40, 0))
    expect(api.saveLayout).not.toHaveBeenCalled()
    expect(api.deleteShape).not.toHaveBeenCalled()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    await user.click(button('Open card Docs'))
    expect(screen.getByRole('dialog', { name: 'Card' })).toBeInTheDocument()
  })
})

describe('the text editor', () => {
  test('zooms in when the canvas is too small to read', async () => {
    const { user } = await show({ items: [], shapes: [note(5), note(6, { x: 4000 })] })
    expect(viewNow().zoom).toBeLessThan(0.5)
    await user.dblClick(object('Note: Note 5'))
    expect(viewNow().zoom).toBe(1)
  })

  test('Undo right after typing undoes the text, once it is saved', async () => {
    const { user } = await show({ items: [], shapes: [] })
    await user.click(button('Note'))
    await act(async () => click(stage(), screenPoint(100, 100)))
    const answer = deferred()
    const save = api.updateShape.getMockImplementation()
    api.updateShape.mockImplementationOnce(async (...args) => { await answer.promise; return save(...args) })
    await user.type(textbox(), 'hello')
    await user.click(button('Undo'))
    await act(async () => answer.resolve())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })

    expect(api.deleteShape).not.toHaveBeenCalled()
    expect(server.shapes.map(s => s.text)).toEqual([''])
  })

  test('deleting what is being edited closes its editor quietly', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.dblClick(object('Note: Note 5'))
    act(() => stage().focus())
    await act(async () => { fireEvent.keyDown(stage(), { key: 'a', ctrlKey: true }) })
    await act(async () => { fireEvent.keyDown(stage(), { key: 'Delete' }) })
    expect(screen.queryByRole('textbox', { name: 'Text' })).not.toBeInTheDocument()
    expect(screen.queryByText('Someone else removed this.')).not.toBeInTheDocument()
  })
})
