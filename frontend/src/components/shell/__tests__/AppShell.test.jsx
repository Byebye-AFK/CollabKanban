import React from 'react'
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AppShell from '../AppShell'

// Closed, the drawer is aria-hidden and so has no accessible name to query by.
const drawer = () => document.getElementById('app-sidebar')
const logo = () => screen.getByRole('button', { name: /^CollabKanban, (open|close) sidebar$/ })

const renderShell = (props = {}) =>
  render(<AppShell user={{ name: 'Ada', email: 'ada@example.com' }} {...props}><p data-testid="page">Page</p></AppShell>)

const touchSwipe = (fromX, toX) => {
  fireEvent.touchStart(document, { touches: [{ clientX: fromX, clientY: 300 }] })
  fireEvent.touchEnd(document, { changedTouches: [{ clientX: toX, clientY: 302 }] })
}

const mockMatchMedia = (hasMouse) => {
  window.matchMedia = vi.fn().mockImplementation(query => ({
    matches: hasMouse, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }))
}

afterEach(() => { delete window.matchMedia })

describe('AppShell — sidebar drawer', () => {
  test('starts closed, hidden from assistive tech', () => {
    renderShell()

    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
    expect(logo()).toHaveAttribute('aria-expanded', 'false')
    expect(logo()).toHaveAccessibleName('CollabKanban, open sidebar')
  })

  test('the logo opens and closes the drawer', async () => {
    renderShell()

    await userEvent.click(logo())
    expect(drawer()).not.toHaveAttribute('aria-hidden')
    expect(logo()).toHaveAccessibleName('CollabKanban, close sidebar')

    await userEvent.click(logo())
    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })

  test('clicking the backdrop closes the drawer', async () => {
    renderShell()
    await userEvent.click(logo())

    await userEvent.click(screen.getByTestId('app-scrim'))

    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })

  test('Escape closes the drawer and returns focus to the logo', async () => {
    renderShell()
    await userEvent.click(logo())

    await userEvent.keyboard('{Escape}')

    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
    expect(logo()).toHaveFocus()
  })

  test('navigating from the drawer closes it and still navigates', async () => {
    const onNavigate = vi.fn()
    renderShell({ onNavigate })
    await userEvent.click(logo())

    await userEvent.click(screen.getByRole('button', { name: 'Teams' }))

    expect(onNavigate).toHaveBeenCalledWith('teams')
    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })

  test('remembers an open drawer for the session', async () => {
    const { unmount } = renderShell()
    await userEvent.click(logo())
    unmount()

    renderShell()

    expect(drawer()).not.toHaveAttribute('aria-hidden')
  })

  test('a touch swipe right from the left edge opens it; a swipe left closes it', () => {
    renderShell()

    touchSwipe(8, 160)
    expect(drawer()).not.toHaveAttribute('aria-hidden')

    touchSwipe(200, 40)
    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })

  test('a touch swipe right that starts mid-screen does nothing', () => {
    renderShell()

    touchSwipe(300, 460)

    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })

  test('has no arrow tab, and one logo that links to the drawer', () => {
    const { container } = renderShell()

    expect(container.querySelector('.app-sidebar-toggle')).toBeNull()
    expect(screen.getAllByText('CollabKanban')).toHaveLength(1)
    expect(logo()).toHaveAttribute('aria-controls', 'app-sidebar')
    expect(logo()).toHaveTextContent('CollabKanban')
  })

  test('the logo stays visible and usable while the drawer is open', async () => {
    renderShell()
    await userEvent.click(logo())

    expect(logo()).not.toHaveAttribute('inert')
    expect(logo().closest('[aria-hidden="true"]')).toBeNull()
    expect(logo()).toHaveAttribute('aria-expanded', 'true')
    expect(drawer().contains(logo())).toBe(false)
  })

  test('opening with the logo moves focus into the drawer', async () => {
    renderShell()
    await userEvent.click(logo())

    expect(drawer().contains(document.activeElement)).toBe(true)
  })
})

describe('AppShell — hover (mouse devices)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mockMatchMedia(true)
    sessionStorage.clear()
  })
  afterEach(() => { vi.useRealTimers() })

  const move = (el, clientX = 400) => fireEvent.pointerMove(el, { clientX, clientY: 200, pointerType: 'mouse' })
  const wait = (ms) => act(() => { vi.advanceTimersByTime(ms) })
  const isOpen = () => !drawer().hasAttribute('aria-hidden')

  test('queries the real-mouse media feature', () => {
    renderShell()
    expect(window.matchMedia).toHaveBeenCalledWith('(hover: hover) and (pointer: fine)')
  })

  test('resting at the left edge opens the drawer after the delay', () => {
    renderShell()
    move(document, 4)
    wait(100)
    expect(isOpen()).toBe(false)
    wait(60)
    expect(isOpen()).toBe(true)
  })

  test('a brief pass over the edge does not open it', () => {
    renderShell()
    move(document, 4)
    wait(60)
    move(screen.getByTestId('page'), 300)
    wait(1000)
    expect(isOpen()).toBe(false)
  })

  test('opening by hover leaves keyboard focus where it was', () => {
    render(<AppShell user={{ name: 'Ada' }}><input aria-label="Title" /></AppShell>)
    const field = screen.getByLabelText('Title')
    field.focus()

    move(document, 4)
    wait(200)

    expect(isOpen()).toBe(true)
    expect(field).toHaveFocus()
  })

  test('leaving the sidebar onto the page closes it after the delay', () => {
    renderShell()
    move(document, 4)
    wait(200)
    move(drawer(), 100)
    move(screen.getByTestId('page'), 600)
    wait(250)
    expect(isOpen()).toBe(true)
    wait(60)
    expect(isOpen()).toBe(false)
  })

  test('leaving off the top or bottom of the sidebar closes it', () => {
    renderShell()
    move(document, 4)
    wait(200)
    move(drawer(), 100)
    // Above the drawer there is only the page or the document itself.
    move(document.body, 100)
    wait(310)
    expect(isOpen()).toBe(false)
  })

  test('leaving the window closes it (pointerout with no relatedTarget)', () => {
    renderShell()
    move(document, 4)
    wait(200)
    move(drawer(), 100)
    fireEvent.pointerOut(drawer(), { relatedTarget: null, pointerType: 'mouse' })
    wait(310)
    expect(isOpen()).toBe(false)
  })

  test('leaving the window closes it (pointerleave on the document)', () => {
    renderShell()
    move(document, 4)
    wait(200)
    move(drawer(), 100)
    fireEvent.pointerLeave(document, { pointerType: 'mouse' })
    wait(310)
    expect(isOpen()).toBe(false)
  })

  test('coming back before the delay keeps it open', () => {
    renderShell()
    move(document, 4)
    wait(200)
    move(drawer(), 100)
    move(screen.getByTestId('page'), 600)
    wait(200)
    move(drawer(), 100)
    wait(1000)
    expect(isOpen()).toBe(true)
  })

  test('moving onto the logo does not close it', () => {
    renderShell()
    move(document, 4)
    wait(200)
    move(drawer(), 100)
    move(logo(), 40)
    wait(1000)
    expect(isOpen()).toBe(true)
  })

  test('a drawer opened by clicking the logo also closes when the pointer leaves', () => {
    renderShell()
    fireEvent.click(logo())
    expect(isOpen()).toBe(true)
    move(logo(), 40)
    move(screen.getByTestId('page'), 700)
    wait(310)
    expect(isOpen()).toBe(false)
  })

  test('a menu opened from the sidebar counts as inside', () => {
    renderShell()
    fireEvent.click(logo())
    move(drawer(), 100)
    const menu = document.createElement('div')
    menu.setAttribute('role', 'menu')
    document.body.appendChild(menu)
    move(menu, 300)
    wait(1000)
    menu.remove()
    expect(isOpen()).toBe(true)
  })

  test('a hover-open timer that lands on an open drawer does not swallow the next focus move', () => {
    renderShell()
    move(document, 4) // timer pending
    wait(100)
    fireEvent.click(logo()) // opened by click first
    wait(400)
    fireEvent.click(logo()) // close
    expect(isOpen()).toBe(false)
    fireEvent.click(logo()) // open again: focus goes into the drawer
    expect(drawer().contains(document.activeElement)).toBe(true)
  })

  test('clicking the left part of the logo to close does not reopen it', () => {
    renderShell()
    fireEvent.click(logo())
    move(logo(), 12)
    fireEvent.click(logo())
    expect(isOpen()).toBe(false)
    move(logo(), 12)
    wait(1000)
    expect(isOpen()).toBe(false)
  })

  test('a keyboard-opened drawer is not closed by a mouseout after a hover cycle', () => {
    renderShell()
    move(document, 4)
    wait(200)
    move(drawer(), 100)
    move(screen.getByTestId('page'), 600)
    wait(310)
    expect(isOpen()).toBe(false)
    fireEvent.click(logo())
    fireEvent.pointerOut(document.body, { relatedTarget: null, pointerType: 'mouse' })
    wait(1000)
    expect(isOpen()).toBe(true)
  })

  test('touch pointers on a hybrid device do not open the drawer', () => {
    renderShell()
    fireEvent.pointerMove(document, { clientX: 4, clientY: 200, pointerType: 'touch' })
    wait(1000)
    expect(isOpen()).toBe(false)
  })

  test('stops listening after unmount', () => {
    const { unmount } = renderShell()
    const baseline = vi.getTimerCount()
    move(document, 4)
    expect(vi.getTimerCount()).toBe(baseline + 1)
    unmount()
    expect(vi.getTimerCount()).toBe(baseline)
  })
})

describe('AppShell — touch devices', () => {
  beforeEach(() => { vi.useFakeTimers(); mockMatchMedia(false); sessionStorage.clear() })
  afterEach(() => { vi.useRealTimers() })

  test('hovering the edge does nothing; tap and swipe still work', () => {
    renderShell()
    fireEvent.pointerMove(document, { clientX: 4, clientY: 200, pointerType: 'mouse' })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(drawer()).toHaveAttribute('aria-hidden', 'true')

    fireEvent.click(logo())
    expect(drawer()).not.toHaveAttribute('aria-hidden')

    fireEvent.pointerMove(screen.getByTestId('page'), { clientX: 700, clientY: 200, pointerType: 'mouse' })
    act(() => { vi.advanceTimersByTime(1000) })
    expect(drawer()).not.toHaveAttribute('aria-hidden')

    touchSwipe(200, 40)
    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })
})
