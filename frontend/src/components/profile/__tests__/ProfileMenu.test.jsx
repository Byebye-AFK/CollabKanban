import React from 'react'
import { describe, test, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ProfileMenu from '../ProfileMenu'
import PageHeader from '../../shell/PageHeader'
import TaskCard from '../../TaskCard'
import { ProfileContext } from '../../../context/profileContext'

const user = { userId: 3, name: 'Ann Lee', email: 'ann@x.io', avatarUrl: 'http://x/me' }
const provide = (ui, value = { user, onSignOut: vi.fn(), startProfileSave: () => ({ canSend: () => true, apply: () => {} }) }) =>
  render(<ProfileContext.Provider value={value}>{ui}</ProfileContext.Provider>)
const button = () => screen.getByRole('button', { name: 'Your profile' })

describe('ProfileMenu', () => {
  test('renders nothing without a user', () => {
    const { container } = render(<ProfileMenu />)
    expect(container).toBeEmptyDOMElement()
  })

  test('opens with name, email and actions, and signs out', async () => {
    const onSignOut = vi.fn()
    provide(<ProfileMenu />, { user, onSignOut })
    expect(button()).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(button())
    expect(button()).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Ann Lee')).toBeInTheDocument()
    expect(screen.getByText('ann@x.io')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onSignOut).toHaveBeenCalled()
  })

  test('offers Edit profile only once the server has sent the profile', async () => {
    const reloadProfile = vi.fn()
    provide(<ProfileMenu />, { user: { name: 'ann', email: 'ann@x.io' }, reloadProfile })
    await userEvent.click(button())
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit profile' })).not.toBeInTheDocument()
    expect(reloadProfile).toHaveBeenCalledTimes(1)
  })

  test('Escape closes it and returns focus to the button', async () => {
    provide(<ProfileMenu />)
    await userEvent.click(button())
    await userEvent.tab()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('group', { name: 'Profile' })).not.toBeInTheDocument()
    expect(button()).toHaveFocus()
  })

  test('the dialog returns focus to the button when it closes', async () => {
    provide(<ProfileMenu />)
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('button', { name: 'Edit profile' }))
    expect(screen.getByRole('dialog', { name: 'Edit profile' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(button()).toHaveFocus()
  })

  test('carries the theme switch', async () => {
    provide(<ProfileMenu />)
    await userEvent.click(button())
    await userEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }))
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Switch to light mode' }))
  })
})

describe('PageHeader', () => {
  test('puts the profile last, after the theme toggle', () => {
    provide(<PageHeader><button>Own</button></PageHeader>)
    const names = screen.getAllByRole('button').map(b => b.getAttribute('aria-label') || b.textContent)
    expect(names).toEqual(['Own', 'Switch to dark mode', 'Your profile'])
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toHaveClass('app-header-theme')
  })

  test('keeps a plain theme toggle without a user', () => {
    render(<PageHeader />)
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).not.toHaveClass('app-header-theme')
    expect(screen.queryByRole('button', { name: 'Your profile' })).not.toBeInTheDocument()
  })
})

describe('your own picture in a list', () => {
  const card = { cardId: 1, title: 'T', assignedTo: 3, assignedToName: 'ann', assignedToAvatarPath: '/avatars/old' }

  test('follows the signed-in user, not what the list loaded', () => {
    provide(<TaskCard card={card} />)
    expect(screen.getByRole('img', { name: 'Ann Lee' }).querySelector('img')).toHaveAttribute('src', 'http://x/me')
  })

  test('other people keep what the server sent', () => {
    provide(<TaskCard card={{ ...card, assignedTo: 9, assignedToName: 'Dan' }} />)
    expect(screen.getByRole('img', { name: 'Dan' }).querySelector('img').getAttribute('src')).toMatch(/\/avatars\/old$/)
  })
})
