import { beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen } from '@testing-library/react'

vi.mock('../../../api/whiteboardApi', async importOriginal => {
  const real = await importOriginal()
  return Object.fromEntries(Object.entries(real).map(([name, value]) =>
    [name, /^(parse|tasks|clean)|^MAX/.test(name) ? value : vi.fn()]))
})

import * as api from '../../../api/whiteboardApi'
import {
  drag, fakeServer, frame, liveChange, note, object, onBoard, placeOf, pointer, screenPoint, show, stage, viewNow, waiting,
} from './harness'

beforeEach(fakeServer)

describe('opening and closing', () => {
  test('fills the screen, fits the content, stops the page scrolling and gives it back', async () => {
    const { user } = await show({ items: [waiting, onBoard(2, 'Far', 'TODO', { x: 4000 })] })
    expect(document.body.style.overflow).toBe('hidden')
    expect(viewNow().zoom).toBeLessThan(0.3)
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(document.body.style.overflow).toBe('')
  })

  test('Escape drops the tool, then the selection, then closes', async () => {
    const { user } = await show()
    await user.click(screen.getByRole('button', { name: 'Note' }))
    act(() => object('Task Fix login').focus())
    await user.keyboard(' ')
    expect(object('Task Fix login')).toHaveAccessibleDescription('Selected')
    await user.keyboard('{Escape}')
    expect(screen.getByRole('button', { name: 'Select' })).toHaveAttribute('aria-pressed', 'true')
    expect(object('Task Fix login')).toHaveAccessibleDescription('Selected')
    await user.keyboard('{Escape}')
    expect(object('Task Fix login')).not.toHaveAccessibleDescription('Selected')
    await user.keyboard('{Escape}')
    expect(screen.getByText('closed')).toBeInTheDocument()
  })
})

describe('moving around', () => {
  test('dragging empty space and the wheel pan; buttons and ctrl+wheel zoom; Fit returns', async () => {
    const { user } = await show()
    const start = viewNow()
    drag(stage(), { clientX: 5, clientY: 5 }, 30, 20)
    expect(viewNow()).toMatchObject({ x: start.x + 30, y: start.y + 20 })
    fireEvent.wheel(stage(), { deltaX: 10, deltaY: 40 })
    expect(viewNow()).toMatchObject({ x: start.x + 20, y: start.y - 20 })

    await user.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(viewNow().zoom).toBeGreaterThan(start.zoom)
    fireEvent.wheel(stage(), { ctrlKey: true, deltaY: 10000, clientX: 100, clientY: 100 })
    fireEvent.wheel(stage(), { ctrlKey: true, deltaY: 10000, clientX: 100, clientY: 100 })
    for (let i = 0; i < 10; i += 1) fireEvent.wheel(stage(), { ctrlKey: true, deltaY: 100 })
    expect(viewNow().zoom).toBe(0.2)
    await user.click(screen.getByRole('button', { name: 'Fit' }))
    expect(viewNow()).toEqual(start)
  })

  test('two fingers pinch to zoom', async () => {
    await show()
    const zoom = viewNow().zoom
    pointer('pointerdown', stage(), { clientX: 100, clientY: 100 }, { pointerType: 'touch', pointerId: 1 })
    pointer('pointerdown', stage(), { clientX: 200, clientY: 100 }, { pointerType: 'touch', pointerId: 2 })
    pointer('pointermove', stage(), { clientX: 250, clientY: 100 }, { pointerType: 'touch', pointerId: 2 })
    expect(viewNow().zoom).toBeCloseTo(zoom * 1.5)
  })

  test('holding space pans even when starting on an object', async () => {
    await show()
    const start = viewNow()
    fireEvent.keyDown(stage(), { key: ' ' })
    drag(object('Task Fix login'), screenPoint(10, 10), 40, 0)
    fireEvent.keyUp(stage(), { key: ' ' })
    expect(viewNow().x).toBe(start.x + 40)
    expect(api.saveLayout).not.toHaveBeenCalled()
  })
})

describe('dragging an object', () => {
  test('follows the pointer and saves once, at the end', async () => {
    await show({ shapes: [note(5)] })
    const tile = object('Task Fix login')
    const { zoom } = viewNow()
    const from = screenPoint(10, 10)
    pointer('pointerdown', tile, from)
    pointer('pointermove', tile, { clientX: from.clientX + 50 * zoom, clientY: from.clientY })
    pointer('pointermove', tile, { clientX: from.clientX + 100 * zoom, clientY: from.clientY + 20 * zoom })
    await frame()
    expect(placeOf(tile)).toEqual({ x: 100, y: 20 })
    expect(api.saveLayout).not.toHaveBeenCalled()
    await act(async () => pointer('pointerup', tile, { clientX: from.clientX + 100 * zoom, clientY: from.clientY + 20 * zoom }))

    expect(api.saveLayout).toHaveBeenCalledTimes(1)
    expect(api.saveLayout).toHaveBeenCalledWith(1, { items: [{ id: 1, x: 100, y: 20 }], shapes: [] }, expect.any(AbortSignal))
    expect(placeOf(tile)).toEqual({ x: 100, y: 20 })
  })

  test('a live refetch mid-drag does not make it jump', async () => {
    await show()
    const tile = object('Task Fix login')
    const from = screenPoint(10, 10)
    pointer('pointerdown', tile, from)
    pointer('pointermove', tile, { clientX: from.clientX + 60, clientY: from.clientY })
    const held = placeOf(tile)
    await liveChange({ items: [{ ...waiting, x: 900, y: 900 }] })
    expect(placeOf(tile)).toEqual(held)
  })

  test('a failed move snaps back and says so', async () => {
    api.saveLayout.mockRejectedValue(new Error('No connection'))
    await show()
    await act(async () => drag(object('Task Fix login'), screenPoint(10, 10), 80, 0))
    expect(placeOf(object('Task Fix login'))).toEqual({ x: 0, y: 0 })
    expect(screen.getByRole('alert')).toHaveTextContent('No connection')
  })
})
