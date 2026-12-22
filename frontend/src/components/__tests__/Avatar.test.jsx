import React from 'react'
import { test, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import Avatar from '../Avatar'

const img = () => document.querySelector('img')

test('shows initials without a picture', () => {
  render(<Avatar name="Ann Lee" />)
  expect(screen.getByRole('img', { name: 'Ann Lee' })).toHaveTextContent('AL')
  expect(img()).toBeNull()
})

test('falls back to initials when the picture fails, and tries a new one', () => {
  const { rerender } = render(<Avatar name="Ann Lee" src="http://x/a" />)
  expect(img()).toHaveAttribute('src', 'http://x/a')
  fireEvent.error(img())
  expect(img()).toBeNull()
  expect(screen.getByRole('img', { name: 'Ann Lee' })).toHaveTextContent('AL')

  rerender(<Avatar name="Ann Lee" src="http://x/b" />)
  expect(img()).toHaveAttribute('src', 'http://x/b')
  fireEvent.error(img())
  rerender(<Avatar name="Ann Lee" src="http://x/a" />)
  expect(img()).toHaveAttribute('src', 'http://x/a')
})
