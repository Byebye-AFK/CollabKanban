import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'

vi.mock('../../../api/whiteboardApi', async importOriginal => {
  const real = await importOriginal()
  return Object.fromEntries(Object.entries(real).map(([name, value]) =>
    [name, /^(parse|tasks|clean)|^MAX/.test(name) ? value : vi.fn()]))
})

import * as api from '../../../api/whiteboardApi'
import {
  addBox, arrow, click, drag, fakeServer, itemEnd, liveChange, note, object, onBoard, placeOf, screenPoint, server,
  shapeEnd, show, stage, waiting,
} from './harness'

beforeEach(fakeServer)
afterEach(() => vi.useRealTimers())

const button = name => screen.getByRole('button', { name })
const two = { shapes: [note(5), note(6, { x: 400 })] }
const isSelected = name => object(name).classList.contains('is-selected')
const press = async (key, init) => act(async () => { fireEvent.keyDown(document.activeElement, { key, ...init }) })
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
const undo = async () => { await act(async () => button('Undo').click()); await settle() }
const redo = async () => { await act(async () => button('Redo').click()); await settle() }

describe('selecting', () => {
  test('click, shift-click and a shift-drag marquee', async () => {
    await show(two)
    click(object('Note: Note 5'))
    expect(isSelected('Note: Note 5')).toBe(true)
    click(object('Note: Note 6'), { clientX: 5, clientY: 5 }, { shiftKey: true })
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    click(object('Note: Note 6'), { clientX: 5, clientY: 5 }, { shiftKey: true })
    expect(isSelected('Note: Note 6')).toBe(false)
    click(stage())
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument()

    const from = screenPoint(-20, 280)
    const to = screenPoint(650, 480)
    drag(stage(), from, to.clientX - from.clientX, to.clientY - from.clientY, { shiftKey: true })
    expect(screen.getByText('2 selected')).toBeInTheDocument()
  })

  test('a shift-drag starting on a box draws a marquee; a shift-click still picks the box', async () => {
    await show({ items: [], shapes: [note(5, { kind: 'BOX', text: '', x: 0, y: 0, width: 800, height: 600 }), note(6, { x: 100, y: 100 })] })
    const from = screenPoint(80, 80)
    const to = screenPoint(400, 300)
    drag(object('Box'), from, to.clientX - from.clientX, to.clientY - from.clientY, { shiftKey: true })
    expect(screen.getByText('1 selected')).toBeInTheDocument()
    expect(isSelected('Note: Note 6')).toBe(true)
    expect(api.saveLayout).not.toHaveBeenCalled()
    click(object('Box'), screenPoint(10, 10), { shiftKey: true })
    expect(screen.getByText('2 selected')).toBeInTheDocument()
  })

  test('selected things move together, in one save', async () => {
    await show(two)
    click(object('Note: Note 5'))
    click(object('Note: Note 6'), { clientX: 5, clientY: 5 }, { shiftKey: true })
    await act(async () => drag(object('Note: Note 5'), screenPoint(10, 310), 0, 60))
    expect(api.saveLayout).toHaveBeenCalledTimes(1)
    expect(api.saveLayout.mock.calls[0][1].shapes.map(s => s.id)).toEqual([5, 6])
    expect(placeOf(object('Note: Note 6')).y).toBeGreaterThan(300)
  })

  test('select all and Delete', async () => {
    await show({ ...two, arrows: [arrow(9, shapeEnd(5), shapeEnd(6))] })
    act(() => stage().focus())
    await press('a', { ctrlKey: true })
    expect(screen.getByText('4 selected')).toBeInTheDocument()
    await press('Delete')
    await settle()
    expect(server).toEqual({ items: [], shapes: [], arrows: [] })
  })

  test('arrow keys nudge, and save once after a pause', async () => {
    await show(two)
    vi.useFakeTimers()
    act(() => object('Note: Note 5').focus())
    await press('ArrowRight')
    await press('ArrowRight')
    await press('ArrowDown', { shiftKey: true })
    expect(placeOf(object('Note: Note 5'))).toEqual({ x: 2, y: 310 })
    expect(api.saveLayout).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(600) })
    expect(api.saveLayout).toHaveBeenCalledTimes(1)
    expect(api.saveLayout.mock.calls[0][1].shapes[0]).toMatchObject({ x: 2, y: 310 })
  })

  test('Alt + an arrow key never reaches the browser, where Alt + Left goes back', async () => {
    await show()
    act(() => object('Task Fix login').focus())
    expect(fireEvent.keyDown(document.activeElement, { key: 'ArrowLeft', altKey: true })).toBe(false)
  })

  test('closing does not lose a nudge', async () => {
    await show(two)
    act(() => object('Note: Note 5').focus())
    await press('ArrowRight')
    await act(async () => button('Close').click())
    expect(api.saveLayout).toHaveBeenCalledTimes(1)
  })
})

describe('undo and redo', () => {
  test('a move, by button and by keyboard', async () => {
    await show(two)
    expect(button('Undo')).toBeDisabled()
    await act(async () => drag(object('Note: Note 5'), screenPoint(10, 310), 0, 90))
    const moved = placeOf(object('Note: Note 5'))
    await undo()
    expect(placeOf(object('Note: Note 5'))).toEqual({ x: 0, y: 300 })
    await redo()
    expect(placeOf(object('Note: Note 5'))).toEqual(moved)
    act(() => stage().focus())
    await press('z', { ctrlKey: true })
    await settle()
    expect(placeOf(object('Note: Note 5'))).toEqual({ x: 0, y: 300 })
    await press('Z', { metaKey: true, shiftKey: true })
    await settle()
    expect(placeOf(object('Note: Note 5'))).toEqual(moved)
  })

  test('a nudge not yet saved is saved, then undone', async () => {
    await show(two)
    act(() => object('Note: Note 5').focus())
    await press('ArrowRight')
    await undo()
    expect(api.saveLayout).toHaveBeenCalledTimes(2)
    expect(placeOf(object('Note: Note 5'))).toEqual({ x: 0, y: 300 })
  })

  test('undoing a delete brings the object and its arrows back, and older history follows it', async () => {
    const { user } = await show({ ...two, arrows: [arrow(9, itemEnd(1), shapeEnd(5))] })
    await act(async () => drag(object('Note: Note 5'), screenPoint(10, 310), 0, 90))
    await user.click(object('Note: Note 5'))
    await user.click(button('Delete selection'))
    expect(server.arrows).toEqual([])
    await undo()

    const [, back] = server.shapes
    expect(back).toMatchObject({ text: 'Note 5', color: 'YELLOW', width: 200 })
    expect(back.id).not.toBe(5)
    expect(server.arrows).toEqual([expect.objectContaining({ from: itemEnd(1), to: shapeEnd(back.id) })])
    await undo()
    expect(server.shapes.find(s => s.id === back.id)).toMatchObject({ x: 0, y: 300 })
    await redo()
    await redo()
    expect(server.shapes.map(s => s.id)).toEqual([6])
  })

  test('creating tasks, cards, shapes and arrows can be undone and redone', async () => {
    const { user } = await show({ items: [], shapes: [] })
    await user.type(addBox(), 'One{Enter}')
    await user.click(button('Add cards'))
    await user.click(screen.getByRole('checkbox', { name: /Docs/ }))
    await user.click(button('Add 1 card'))
    await user.click(button('Box'))
    act(() => stage().focus())
    await press('Enter')
    await undo()
    await undo()
    await undo()
    expect(server).toEqual({ items: [], shapes: [], arrows: [] })
    await redo()
    await redo()
    await redo()
    expect(server.items.map(i => i.name)).toEqual(['One', 'Card 41'])
    expect(server.shapes).toHaveLength(1)
  })

  test('text, colour and task edits', async () => {
    const { user } = await show({ shapes: [note(5)] })
    await user.dblClick(object('Note: Note 5'))
    await user.type(screen.getByRole('textbox', { name: 'Text' }), '!{Control>}{Enter}{/Control}')
    await user.click(object('Note: Note 5!'))
    await user.click(button('Green'))
    await user.click(button('Edit Fix login'))
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), ' now{Enter}')
    await undo()
    await undo()
    await undo()
    expect(server.items[0].name).toBe('Fix login')
    expect(server.shapes[0]).toMatchObject({ text: 'Note 5', color: 'YELLOW' })
    await redo()
    expect(server.shapes[0].text).toBe('Note 5!')
  })

  test('Clear finished can be undone', async () => {
    const { user } = await show({ items: [waiting, onBoard(2, 'Old', 'DONE')] })
    await user.click(button('Clear finished'))
    await undo()
    expect(api.addCards).toHaveBeenCalledWith(1, [{ cardId: 42, x: 600, y: 0 }])
  })

  test('when someone else changed it, says so and drops it', async () => {
    await show(two)
    await act(async () => drag(object('Note: Note 5'), screenPoint(10, 310), 0, 90))
    await liveChange({ shapes: [note(5, { x: 999 }), two.shapes[1]] })
    await undo()
    expect(screen.getByRole('alert')).toHaveTextContent('Someone else changed that since, so it cannot be undone.')
    expect(placeOf(object('Note: Note 5')).x).toBe(999)
    expect(button('Undo')).toBeDisabled()
    expect(button('Redo')).toBeDisabled()
  })

  test('a task since pushed is not taken off by undoing its creation', async () => {
    const { user } = await show({ items: [] })
    await user.type(addBox(), 'One{Enter}')
    await liveChange({ items: [{ ...server.items[0], card: { cardId: 5, title: 'One', status: 'TODO' } }] })
    await undo()
    expect(api.deleteTask).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('cannot be undone')
  })

  test('a refusal from the server is shown', async () => {
    const { user } = await show({ items: [onBoard(3, 'Doing it', 'IN_PROGRESS')] })
    await user.click(button('Take Doing it off the whiteboard'))
    await user.click(button('Confirm: Take Doing it off the whiteboard'))
    api.addCards.mockRejectedValue(Object.assign(new Error('That card is already on the whiteboard'), { status: 409 }))
    await undo()
    expect(screen.getByRole('alert')).toHaveTextContent('already on the whiteboard')
    expect(button('Undo')).toBeDisabled()
  })
})
