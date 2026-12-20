import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'

const request = vi.fn()
vi.mock('../../../api/client', () => ({ request: (...a) => request(...a) }))

import MyRequests from '../MyRequests'

beforeEach(() => { request.mockReset() })

describe('MyRequests', () => {
  test('lists pending and declined requests in plain words', async () => {
    request.mockResolvedValue([
      { requestId: 1, teamId: 7, teamName: 'Design', boardName: 'Sprint', status: 'PENDING' },
      { requestId: 2, teamId: 8, teamName: 'Ops', boardName: 'Ops board', status: 'REJECTED' },
    ])
    render(<MyRequests />)
    expect(await screen.findByRole('heading', { name: 'Your requests' })).toBeInTheDocument()
    expect(screen.getByText('Waiting for approval to join Design')).toBeInTheDocument()
    expect(screen.getByText('Ops: a Team Leader declined your request')).toBeInTheDocument()
    expect(screen.queryByText(/REJECTED|PENDING/)).not.toBeInTheDocument()
    expect(request).toHaveBeenCalledWith('/join-requests/mine')
  })

  test.each([[[]], [null]])('renders nothing when empty (%o)', async (data) => {
    request.mockResolvedValue(data)
    const { container } = render(<MyRequests />)
    await waitFor(() => expect(request).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })

  test('renders nothing when the request fails', async () => {
    request.mockImplementation(() => { const p = Promise.reject(new Error('down')); p.catch(() => {}); return p })
    let container
    await act(async () => { ({ container } = render(<MyRequests />)) })
    expect(request).toHaveBeenCalledTimes(1)
    expect(container).toBeEmptyDOMElement()
  })
})
