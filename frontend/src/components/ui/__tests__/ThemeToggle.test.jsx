import React from 'react'
import { afterEach, expect, test } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ThemeToggle from '../ThemeToggle'
import PageHeader from '../../shell/PageHeader'

afterEach(() => {
  localStorage.clear()
  delete document.documentElement.dataset.theme
})

test('switches to dark and back, by mouse and keyboard', async () => {
  const user = userEvent.setup()
  render(<ThemeToggle />)
  await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }))
  expect(document.documentElement.dataset.theme).toBe('dark')
  screen.getByRole('button', { name: 'Switch to light mode' }).focus()
  await user.keyboard('{Enter}')
  expect(document.documentElement.dataset.theme).toBe('light')
})

test('every toggle on the page stays in step', async () => {
  const user = userEvent.setup()
  render(<><ThemeToggle /><ThemeToggle /></>)
  await user.click(screen.getAllByRole('button')[0])
  expect(screen.getAllByRole('button', { name: 'Switch to light mode' })).toHaveLength(2)
})

test('the page header carries one even with no controls of its own', () => {
  render(<PageHeader crumbs={['Boards']} />)
  expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toBeInTheDocument()
})
