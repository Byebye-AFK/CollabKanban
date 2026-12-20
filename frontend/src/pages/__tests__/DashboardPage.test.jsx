import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const getDashboard = vi.fn()

vi.mock('../../api/dashboardApi', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, getDashboard: (...a) => getDashboard(...a) }
})

// jsdom has no canvas 2D context, and the graph is irrelevant to the header.
vi.mock('../../components/dashboard/GraphView', () => ({ default: () => null }))

import DashboardPage from '../DashboardPage'

beforeEach(() => {
  getDashboard.mockReset().mockResolvedValue({
    workspaces: [],
    stats: { workspaces: 0, boards: 0, teams: 0, members: 0, openCards: 0, done: 0, recent: [] },
  })
})

describe('DashboardPage header', () => {
  test('offers no placeholder invite link or copy button', async () => {
    render(<DashboardPage user={{ name: 'Ann Lee', email: 'ann@example.com' }} onNavigate={() => {}} />)
    await screen.findByText(/Ann/)

    expect(screen.queryByRole('button', { name: /invite/i })).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/copy invite link/i)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/-wk21|\/invite\//)
  })
})
