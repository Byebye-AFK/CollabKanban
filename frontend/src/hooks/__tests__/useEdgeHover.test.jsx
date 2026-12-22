import React, { useRef } from 'react'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, act, fireEvent } from '@testing-library/react'
import { useEdgeHover, useHasMouse, EDGE_PX, OPEN_DELAY_MS, CLOSE_DELAY_MS } from '../useEdgeHover'

let mqls = []
function mockMouse(matches) {
  mqls = []
  window.matchMedia = vi.fn().mockImplementation(query => {
    const listeners = new Set()
    const mql = {
      matches, media: query,
      addEventListener: vi.fn((type, fn) => { if (type === 'change') listeners.add(fn) }),
      removeEventListener: vi.fn((type, fn) => { if (type === 'change') listeners.delete(fn) }),
      // Test helper: flips `matches` and notifies like a real MediaQueryList.
      fire(next) { mql.matches = next; listeners.forEach(fn => fn({ matches: next })) },
    }
    mqls.push(mql)
    return mql
  })
}

function Harness({ isOpen, onOpen, onClose }) {
  const sidebarRef = useRef(null)
  const logoRef = useRef(null)
  useEdgeHover({ isOpen, onOpen, onClose, insideRefs: [sidebarRef, logoRef], noOpenRefs: [logoRef] })
  return (
    <div>
      <nav ref={sidebarRef} data-testid="side"><button>in</button></nav>
      <button ref={logoRef} data-testid="logo">logo</button>
      <div data-testid="page" />
      <div role="menu" data-testid="menu" />
    </div>
  )
}

const move = (el, clientX = 400, extra = {}) =>
  fireEvent.pointerMove(el, { clientX, clientY: 200, pointerType: 'mouse', ...extra })

describe('useEdgeHover', () => {
  let onOpen, onClose
  beforeEach(() => {
    vi.useFakeTimers()
    mockMouse(true)
    onOpen = vi.fn()
    onClose = vi.fn()
  })
  afterEach(() => { vi.useRealTimers(); delete window.matchMedia })

  const setup = (isOpen = false) => render(<Harness isOpen={isOpen} onOpen={onOpen} onClose={onClose} />)

  test('opens after the pointer rests in the edge strip', () => {
    setup()
    move(document, EDGE_PX - 1)
    act(() => { vi.advanceTimersByTime(OPEN_DELAY_MS - 1) })
    expect(onOpen).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  test('moving within the strip does not restart the delay', () => {
    setup()
    move(document, 2)
    act(() => { vi.advanceTimersByTime(100) })
    move(document, 8)
    act(() => { vi.advanceTimersByTime(OPEN_DELAY_MS - 100) })
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  test('a brief pass through the strip does not open', () => {
    setup()
    move(document, 3)
    act(() => { vi.advanceTimersByTime(50) })
    move(document, 300)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('the strip is exclusive of its edge width', () => {
    setup()
    move(document, EDGE_PX + 1)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('does nothing on a device without a real mouse', () => {
    mockMouse(false)
    setup()
    move(document, 2)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('does nothing when matchMedia is missing', () => {
    delete window.matchMedia
    setup()
    move(document, 2)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('onOpen is told it came from hover', () => {
    setup()
    move(document, 2)
    act(() => { vi.advanceTimersByTime(OPEN_DELAY_MS) })
    expect(onOpen).toHaveBeenCalledWith({ source: 'hover' })
  })

  test('closes after the pointer leaves the sidebar onto the page', () => {
    const { getByTestId } = setup(true)
    move(getByTestId('side'))
    move(getByTestId('page'))
    act(() => { vi.advanceTimersByTime(CLOSE_DELAY_MS - 1) })
    expect(onClose).not.toHaveBeenCalled()
    act(() => { vi.advanceTimersByTime(1) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('closes when the pointer leaves the window', () => {
    const { getByTestId } = setup(true)
    move(getByTestId('side'))
    fireEvent.pointerOut(document.body, { relatedTarget: null, pointerType: 'mouse' })
    act(() => { vi.advanceTimersByTime(CLOSE_DELAY_MS) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('closes on pointerleave of the document', () => {
    const { getByTestId } = setup(true)
    move(getByTestId('side'))
    fireEvent.pointerLeave(document, { pointerType: 'mouse' })
    act(() => { vi.advanceTimersByTime(CLOSE_DELAY_MS) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('re-entering the sidebar cancels the close', () => {
    const { getByTestId } = setup(true)
    move(getByTestId('side'))
    move(getByTestId('page'))
    act(() => { vi.advanceTimersByTime(200) })
    move(getByTestId('side'))
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onClose).not.toHaveBeenCalled()
  })

  test('the logo and open menus count as inside', () => {
    const { getByTestId } = setup(true)
    move(getByTestId('side'))
    move(getByTestId('logo'))
    move(getByTestId('menu'))
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onClose).not.toHaveBeenCalled()
  })

  test('does not close while a dialog from the sidebar is open', () => {
    const { getByTestId } = setup(true)
    move(getByTestId('side'))
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    move(getByTestId('page'))
    act(() => { vi.advanceTimersByTime(1000) })
    dialog.remove()
    expect(onClose).not.toHaveBeenCalled()
  })

  test('a pointer that never entered the sidebar does not close it', () => {
    const { getByTestId } = setup(true)
    move(getByTestId('page'))
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onClose).not.toHaveBeenCalled()
  })

  test('closing does not happen when already closed', () => {
    const { getByTestId } = setup(false)
    move(getByTestId('page'))
    fireEvent.pointerLeave(document, { pointerType: 'mouse' })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onClose).not.toHaveBeenCalled()
  })

  test('a pending timer is cancelled when the drawer closes by other means', () => {
    const { getByTestId, rerender } = setup(true)
    move(getByTestId('side'))
    move(getByTestId('page'))
    rerender(<Harness isOpen={false} onOpen={onOpen} onClose={onClose} />)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onClose).not.toHaveBeenCalled()
  })

  test('clears timers and listeners on unmount', () => {
    const { unmount } = setup()
    move(document, 2)
    unmount()
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
    move(document, 2)
    expect(vi.getTimerCount()).toBe(0)
  })

  test('does not call onOpen when the drawer is already open at the timer', () => {
    const { rerender } = setup(false)
    move(document, 2)
    rerender(<Harness isOpen onOpen={onOpen} onClose={onClose} />)
    act(() => { vi.advanceTimersByTime(OPEN_DELAY_MS * 2) })
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('hasEntered resets when a hover-open drawer is closed by the timer', () => {
    const { getByTestId, rerender } = setup(false)
    move(document, 2)
    act(() => { vi.advanceTimersByTime(OPEN_DELAY_MS) })
    rerender(<Harness isOpen onOpen={onOpen} onClose={onClose} />)
    move(getByTestId('page'))
    act(() => { vi.advanceTimersByTime(CLOSE_DELAY_MS) })
    expect(onClose).toHaveBeenCalledTimes(1)
    rerender(<Harness isOpen={false} onOpen={onOpen} onClose={onClose} />)
    // Reopened by keyboard; the mouse never entered it, so mouseout must not close.
    rerender(<Harness isOpen onOpen={onOpen} onClose={onClose} />)
    fireEvent.pointerOut(document.body, { relatedTarget: null, pointerType: 'mouse' })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  test('hasEntered resets across closed->open->closed without a mousemove', () => {
    const { getByTestId, rerender } = setup(true)
    move(getByTestId('side'))
    rerender(<Harness isOpen={false} onOpen={onOpen} onClose={onClose} />)
    rerender(<Harness isOpen onOpen={onOpen} onClose={onClose} />)
    fireEvent.pointerOut(document.body, { relatedTarget: null, pointerType: 'mouse' })
    fireEvent.pointerLeave(document, { pointerType: 'mouse' })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onClose).not.toHaveBeenCalled()
  })

  test('does not start the open timer while a dialog exists', () => {
    setup()
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    move(document, 2)
    act(() => { vi.advanceTimersByTime(1000) })
    dialog.remove()
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('ignores touch and pen pointers', () => {
    const { getByTestId } = setup()
    move(document, 2, { pointerType: 'touch' })
    move(document, 2, { pointerType: 'pen' })
    move(document, 2, { pointerType: '' })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
    expect(getByTestId('page')).toBeTruthy()
  })

  test('touch pointers do not close an open drawer', () => {
    const { getByTestId } = setup(true)
    move(getByTestId('side'))
    move(getByTestId('page'), 400, { pointerType: 'touch' })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onClose).not.toHaveBeenCalled()
  })

  test('window blur clears a pending open timer', () => {
    setup()
    move(document, 2)
    fireEvent.blur(window)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('does not arm the open timer over the logo button', () => {
    const { getByTestId } = setup()
    move(getByTestId('logo'), 2)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('moving from the strip onto the logo cancels a pending open', () => {
    const { getByTestId } = setup()
    move(document, 2)
    act(() => { vi.advanceTimersByTime(50) })
    move(getByTestId('logo'), 4)
    act(() => { vi.advanceTimersByTime(1000) })
    expect(onOpen).not.toHaveBeenCalled()
  })

  test('removes every listener it added on unmount', () => {
    const docAdd = vi.spyOn(document, 'addEventListener')
    const docRemove = vi.spyOn(document, 'removeEventListener')
    const winAdd = vi.spyOn(window, 'addEventListener')
    const winRemove = vi.spyOn(window, 'removeEventListener')
    const { unmount } = setup()
    const added = (spy, names) => spy.mock.calls.filter(c => names.includes(c[0]))
    unmount()
    for (const [add, remove] of [[docAdd, docRemove], [winAdd, winRemove]]) {
      const mine = added(add, ['pointermove', 'pointerout', 'pointerleave', 'blur'])
      for (const [type, fn] of mine) {
        expect(remove.mock.calls.some(c => c[0] === type && c[1] === fn)).toBe(true)
      }
    }
    expect(added(docAdd, ['pointermove']).length).toBe(1)
    expect(added(winAdd, ['blur']).length).toBe(1)
    vi.restoreAllMocks()
  })
})

describe('useHasMouse', () => {
  beforeEach(() => mockMouse(false))
  afterEach(() => { delete window.matchMedia })

  function Probe() {
    return <span data-testid="v">{String(useHasMouse())}</span>
  }

  test('reacts to matchMedia change events and unsubscribes on unmount', () => {
    const { getByTestId, unmount } = render(<Probe />)
    expect(getByTestId('v').textContent).toBe('false')
    act(() => { mqls[mqls.length - 1].fire(true) })
    expect(getByTestId('v').textContent).toBe('true')
    act(() => { mqls[mqls.length - 1].fire(false) })
    expect(getByTestId('v').textContent).toBe('false')
    const mql = mqls[mqls.length - 1]
    unmount()
    expect(mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function))
  })
})
