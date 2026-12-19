import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AppShell from '../AppShell'

// Closed, the drawer is aria-hidden and so has no accessible name to query by.
const drawer = () => document.getElementById('app-sidebar')
const toggle = () => screen.getByRole('button', { name: /sidebar/i })

const renderShell = (props = {}) =>
  render(<AppShell user={{ name: 'Ada', email: 'ada@example.com' }} {...props}><p>Page</p></AppShell>)

const touchSwipe = (fromX, toX) => {
  fireEvent.touchStart(document, { touches: [{ clientX: fromX, clientY: 300 }] })
  fireEvent.touchEnd(document, { changedTouches: [{ clientX: toX, clientY: 302 }] })
}

describe('AppShell — sidebar drawer', () => {
  test('starts closed, hidden from assistive tech', () => {
    renderShell()

    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
    expect(toggle()).toHaveAttribute('aria-expanded', 'false')
    expect(toggle()).toHaveAccessibleName('Open sidebar')
  })

  test('the arrow button opens and closes the drawer', async () => {
    renderShell()

    await userEvent.click(toggle())
    expect(drawer()).not.toHaveAttribute('aria-hidden')
    expect(toggle()).toHaveAccessibleName('Close sidebar')

    await userEvent.click(toggle())
    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })

  test('clicking the backdrop closes the drawer', async () => {
    renderShell()
    await userEvent.click(toggle())

    await userEvent.click(screen.getByTestId('app-scrim'))

    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })

  test('Escape closes the drawer and returns focus to the toggle', async () => {
    renderShell()
    await userEvent.click(toggle())

    await userEvent.keyboard('{Escape}')

    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
    expect(toggle()).toHaveFocus()
  })

  test('navigating from the drawer closes it and still navigates', async () => {
    const onNavigate = vi.fn()
    renderShell({ onNavigate })
    await userEvent.click(toggle())

    await userEvent.click(screen.getByRole('button', { name: 'Teams' }))

    expect(onNavigate).toHaveBeenCalledWith('teams')
    expect(drawer()).toHaveAttribute('aria-hidden', 'true')
  })

  test('remembers an open drawer for the session', async () => {
    const { unmount } = renderShell()
    await userEvent.click(toggle())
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
})
