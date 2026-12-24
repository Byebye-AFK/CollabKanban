import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen, within } from '@testing-library/react'

vi.mock('../../../api/whiteboardApi', async importOriginal => {
  const real = await importOriginal()
  return Object.fromEntries(Object.entries(real).map(([name, value]) =>
    [name, /^(parse|tasks|clean)|^MAX/.test(name) ? value : vi.fn()]))
})

import * as api from '../../../api/whiteboardApi'
import {
  addBox, arrow, click, conflict, deferred, drag, fakeServer, frame, itemEnd, liveChange, note, object, onBoard,
  placeOf, pointer, screenPoint, server, shapeEnd, show, stage, viewNow, waiting,
} from './harness'

beforeEach(fakeServer)
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const button = name => screen.getByRole('button', { name })
const textbox = () => screen.getByRole('textbox', { name: 'Text' })
const press = async (key, init) => act(async () => { fireEvent.keyDown(document.activeElement, { key, ...init }) })
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
const isSelected = name => object(name).classList.contains('is-selected')
/** The next shape save waits until the returned function is called. */
const holdSave = () => {
  const gate = deferred()
  const save = api.updateShape.getMockImplementation()
  api.updateShape.mockImplementationOnce(async (...args) => { await gate.promise; return save(...args) })
  return () => act(async () => gate.resolve())
}

describe('writes to one shape take turns', () => {
  test('choosing a colour while typing saves both, with no false conflict', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.dblClick(object('Note: Note 5'))
    const release = holdSave()
    await user.type(textbox(), '!')
    await user.click(button('Blue'))
    expect(api.updateShape).toHaveBeenCalledTimes(1)
    await release()
    await settle()

    expect(server.shapes[0]).toMatchObject({ text: 'Note 5!', color: 'BLUE', version: 2 })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('two quick colours end on the second', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.click(object('Note: Note 5'))
    const release = holdSave()
    await user.click(button('Blue'))
    await user.click(button('Yellow'))
    await release()
    await settle()
    expect(server.shapes[0].color).toBe('YELLOW')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('someone else changing the text still warns', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.dblClick(object('Note: Note 5'))
    await user.type(textbox(), ' mine')
    await liveChange({ shapes: [note(5, { text: 'Theirs', version: 1 })] })
    await user.click(addBox())
    await settle()
    expect(screen.getByRole('alert')).toHaveTextContent('Someone else changed this')
    expect(textbox()).toHaveValue('Note 5 mine')
  })
})

describe('many at once', () => {
  const three = {
    shapes: [note(5), note(6, { x: 400 }), note(7, { x: 800 })],
    arrows: [arrow(9, shapeEnd(5), shapeEnd(6))],
  }
  const selectAll = async () => {
    act(() => stage().focus())
    await press('a', { ctrlKey: true })
  }

  test('deleting is one request without the cascaded arrows, one refetch, and undo restores them', async () => {
    await show({ ...three, items: [] })
    await selectAll()
    api.getWhiteboard.mockClear()
    await press('Delete')
    await settle()
    expect(api.removeFromWhiteboard).toHaveBeenCalledTimes(1)
    expect(api.removeFromWhiteboard).toHaveBeenCalledWith(1, { items: [], shapes: [5, 6, 7], arrows: [] })
    expect(api.deleteShape).not.toHaveBeenCalled()
    expect(api.getWhiteboard).toHaveBeenCalledTimes(1)

    await act(async () => button('Undo').click())
    await settle()
    expect(server.shapes).toHaveLength(3)
    expect(server.arrows).toHaveLength(1)
  })

  test('a second Delete while the first is in flight sends nothing', async () => {
    api.removeFromWhiteboard.mockReturnValue(new Promise(() => {}))
    await show(three)
    await selectAll()
    await press('Delete')
    await press('Delete')
    expect(api.removeFromWhiteboard).toHaveBeenCalledTimes(1)
  })

  test('recolouring fetches once, and the swatches wait', async () => {
    const { user } = await show({ ...three, items: [] })
    await selectAll()
    const release = holdSave()
    api.getWhiteboard.mockClear()
    await user.click(button('Blue'))
    expect(button('Green')).toBeDisabled()
    await release()
    await settle()
    expect(server.shapes.map(s => s.color)).toEqual(['BLUE', 'BLUE', 'BLUE'])
    expect(api.getWhiteboard).toHaveBeenCalledTimes(1)
    expect(button('Green')).toBeEnabled()
  })
})

describe('gestures that the browser never ends', () => {
  const start = () => {
    const tile = object('Task Fix login')
    const from = screenPoint(10, 10)
    pointer('pointerdown', tile, from)
    pointer('pointermove', tile, { clientX: from.clientX + 50, clientY: from.clientY })
    expect(placeOf(tile).x).not.toBe(0)
    return { tile, from }
  }
  const isBack = tile => {
    expect(placeOf(tile)).toEqual({ x: 0, y: 0 })
    expect(api.saveLayout).not.toHaveBeenCalled()
  }

  test('the mouse button no longer held', async () => {
    await show()
    const { tile, from } = start()
    pointer('pointermove', tile, from, { buttons: 0 })
    isBack(tile)
  })

  test('the window losing focus, or the capture being lost', async () => {
    await show()
    let { tile } = start()
    act(() => { window.dispatchEvent(new Event('blur')) })
    isBack(tile)
    tile = start().tile
    fireEvent(stage(), new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }))
    isBack(tile)
  })

  test('arrow keys are ignored meanwhile', async () => {
    await show()
    const { tile } = start()
    const held = placeOf(tile)
    act(() => tile.focus())
    await press('ArrowDown')
    expect(placeOf(tile)).toEqual(held)
  })

  test('a picture cannot be dragged off the canvas', async () => {
    await show()
    expect(fireEvent.dragStart(within(object('Task Fix login')).getByRole('img'))).toBe(false)
  })
})

describe('leaving an editor', () => {
  test('Escape keeps what was typed', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.dblClick(object('Note: Note 5'))
    await user.type(textbox(), ' more{Escape}')
    await settle()
    expect(server.shapes[0].text).toBe('Note 5 more')
    expect(screen.queryByRole('textbox', { name: 'Text' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Whiteboard' })).toBeInTheDocument()
  })

  test('closing with a changed task asks first', async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    const { user } = await show()
    await user.click(button('Edit Fix login'))
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), ' now')
    await user.click(button('Close'))
    expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveValue('Fix login now')
    await user.click(button('Close'))
    expect(ask).toHaveBeenCalledTimes(2)
    expect(screen.getByText('closed')).toBeInTheDocument()
  })

  test('a note that fails to save on close keeps the canvas open', async () => {
    api.updateShape.mockRejectedValue(new Error('No connection'))
    const { user } = await show({ shapes: [note(5)] })
    await user.dblClick(object('Note: Note 5'))
    await user.type(textbox(), ' more')
    await user.click(button('Close'))
    await settle()
    expect(textbox()).toHaveValue('Note 5 more')
    expect(screen.getByRole('alert')).toHaveTextContent('No connection')
  })

  test('a note removed by someone else keeps its place and focus', async () => {
    const { user } = await show({ shapes: [note(5), note(6, { x: 400 })] })
    await user.dblClick(object('Note: Note 5'))
    const field = textbox()
    await liveChange({ shapes: [note(6, { x: 400 })] })
    const first = field.closest('[data-key]')
    expect(first.compareDocumentPosition(object('Note: Note 6')) & 4).toBeTruthy()
    expect(field).toHaveFocus()
  })
})

describe('reading everything', () => {
  const long = 'A very long description '.repeat(20).trim()

  test('a viewer selects a note or task and opens its details', async () => {
    const { user } = await show({ items: [{ ...waiting, description: long }], shapes: [note(5, { text: long })], canEdit: false })
    await user.click(object('Task Fix login'))
    await user.click(button('Details'))
    let dialog = screen.getByRole('dialog', { name: 'Task details' })
    expect(within(dialog).getByText('Fix login')).toBeInTheDocument()
    expect(within(dialog).getByText(long)).toBeInTheDocument()
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
    await user.keyboard('{Escape}')

    act(() => object(`Note: ${long.slice(0, 60)}…`).focus())
    await user.keyboard('{Enter}')
    dialog = screen.getByRole('dialog', { name: 'Note details' })
    expect(within(dialog).getByText(long)).toBeInTheDocument()
  })

  test('a selected note scrolls under the wheel instead of panning', async () => {
    const { user } = await show({ shapes: [note(5)] })
    const text = object('Note: Note 5').querySelector('.wb-shape-text')
    Object.defineProperty(text, 'scrollHeight', { value: 500 })
    Object.defineProperty(text, 'clientHeight', { value: 100 })
    const before = viewNow()
    await user.click(object('Note: Note 5'))
    fireEvent.wheel(text, { deltaY: 40 })
    expect(viewNow()).toEqual(before)
  })
})

describe('announcements and history', () => {
  test('the same words are spoken again', async () => {
    const { user } = await show({ items: [] })
    const spoken = () => screen.getByRole('status').firstChild
    await user.type(addBox(), 'One{Enter}')
    const first = spoken()
    await user.type(addBox(), 'Two{Enter}')
    expect(spoken()).toHaveTextContent('1 task added to the whiteboard.')
    expect(spoken()).not.toBe(first)
  })

  test('Undo waits for a move still being saved, and passes over it if refused', async () => {
    const { user } = await show({ items: [], shapes: [note(5), note(6, { x: 400 })] })
    await user.click(object('Note: Note 6'))
    await user.click(button('Delete selection'))
    const gate = deferred()
    api.saveLayout.mockReturnValueOnce(gate.promise)
    await act(async () => drag(object('Note: Note 5'), screenPoint(10, 310), 40, 0))
    await act(async () => button('Undo').click())
    expect(server.shapes).toHaveLength(1)
    await act(async () => gate.reject(new Error('No connection')))
    await settle()
    expect(server.shapes).toHaveLength(2)
    expect(api.saveLayout).toHaveBeenCalledTimes(1)
    expect(button('Undo')).toBeDisabled()
  })

  test('undo after you pushed the new task blames nobody and leaves it', async () => {
    const { user } = await show({ items: [] })
    await user.type(addBox(), 'One{Enter}')
    const pushed = { ...server.items[0], card: { cardId: 5, title: 'One', status: 'TODO' } }
    api.pushTask.mockImplementation(async () => { server.items = [pushed]; return { item: pushed } })
    await user.click(button('Push One to To do'))
    await settle()
    expect(button('Undo')).toBeDisabled()
    expect(api.deleteTask).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('touch', () => {
  const touch = { pointerType: 'touch' }
  const tap = (element, at = { clientX: 5, clientY: 5 }) => click(element, at, touch)

  test('Select several: taps add and remove, a drag on empty space takes an area', async () => {
    const { user } = await show({ shapes: [note(5), note(6, { x: 400 })] })
    await user.click(button('Select several'))
    tap(object('Note: Note 5'))
    tap(object('Note: Note 6'))
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    await frame()
    tap(object('Note: Note 6'), { clientX: 200, clientY: 200 })
    expect(isSelected('Note: Note 6')).toBe(false)

    tap(stage())
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument()
    const from = screenPoint(-20, 280)
    const to = screenPoint(650, 480)
    drag(stage(), from, to.clientX - from.clientX, to.clientY - from.clientY, touch)
    expect(screen.getByText('2 selected')).toBeInTheDocument()
  })

  test('while it is on, the canvas is marked so tile buttons do not catch taps', async () => {
    const { user } = await show()
    expect(stage()).not.toHaveClass('is-several')
    await user.click(button('Select several'))
    expect(stage()).toHaveClass('is-several')
  })

  test('dragging a selected one in Select several moves them all', async () => {
    const { user } = await show({ shapes: [note(5), note(6, { x: 400 })] })
    await user.click(button('Select several'))
    tap(object('Note: Note 5'))
    tap(object('Note: Note 6'))
    await act(async () => drag(object('Note: Note 5'), screenPoint(10, 310), 0, 60, touch))
    expect(api.saveLayout.mock.calls[0][1].shapes.map(s => s.id)).toEqual([5, 6])
  })

  test('a finger that lands on a tile button can still drag the tile, and a tap still presses it', async () => {
    api.pushTask.mockReturnValue(new Promise(() => {}))
    const { user } = await show()
    const push = () => button('Push Fix login to To do')
    await act(async () => drag(push(), screenPoint(100, 70), 0, 60, touch))
    expect(api.saveLayout.mock.calls[0][1].items[0]).toMatchObject({ id: 1 })
    expect(api.pushTask).not.toHaveBeenCalled()
    await user.click(push())
    expect(api.pushTask).toHaveBeenCalledTimes(1)
  })

  test('two taps edit, without a double-click event', async () => {
    await show({ shapes: [note(5)] })
    const at = screenPoint(10, 310)
    tap(object('Note: Note 5'), at)
    expect(screen.queryByRole('textbox', { name: 'Text' })).not.toBeInTheDocument()
    const touched = object('Note: Note 5').querySelector('.wb-shape-text')
    tap(touched, at)
    expect(textbox()).toHaveFocus()
    // The browser's imitation mouse events would take that focus away again,
    // and the touched element is by now gone from the page.
    expect(touched.isConnected).toBe(false)
    expect(fireEvent.touchEnd(touched)).toBe(false)
  })
})
