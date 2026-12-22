import { describe, test, expect, beforeEach, vi } from 'vitest'
import { request, setSessionEndedHandler, notifySessionEnded } from '../client'

function respond(status, body = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}

let fetchMock
beforeEach(() => {
  localStorage.clear()
  fetchMock = vi.fn().mockResolvedValue(respond(200, { ok: 1 }))
  vi.stubGlobal('fetch', fetchMock)
  setSessionEndedHandler(null)
})

describe('request', () => {
  test('sends JSON headers and the bearer token', async () => {
    localStorage.setItem('jwt_token', 'tok')
    await request('/board/1')
    const [url, opts] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/board\/1$/)
    expect(opts.headers).toEqual({ 'Content-Type': 'application/json', Authorization: 'Bearer tok' })
    expect(opts.method).toBe('GET')
  })

  test('omits Authorization without a token', async () => {
    await request('/x')
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBeUndefined()
  })

  test('serialises an object body and passes a string body through', async () => {
    await request('/x', { method: 'POST', body: { a: 1 } })
    await request('/x', { method: 'POST', body: '{"b":2}' })
    expect(fetchMock.mock.calls[0][1].body).toBe('{"a":1}')
    expect(fetchMock.mock.calls[1][1].body).toBe('{"b":2}')
  })

  test('returns null for 204 and parsed JSON otherwise', async () => {
    fetchMock.mockResolvedValueOnce(respond(204))
    expect(await request('/x')).toBeNull()
    expect(await request('/x')).toEqual({ ok: 1 })
  })

  test('throws the backend message with status on failure', async () => {
    fetchMock.mockResolvedValueOnce(respond(409, { message: 'Conflict!' }))
    await expect(request('/x')).rejects.toMatchObject({ message: 'Conflict!', status: 409 })
  })
})

describe('session ended on 401', () => {
  beforeEach(() => localStorage.setItem('jwt_token', 'tok'))

  test('calls the handler once for a burst of parallel 401s and still throws', async () => {
    const handler = vi.fn()
    setSessionEndedHandler(handler)
    fetchMock.mockResolvedValue(respond(401, { message: 'Unauthorized' }))
    const results = await Promise.allSettled([request('/a'), request('/b'), request('/c')])
    expect(results.every(r => r.status === 'rejected' && r.reason.status === 401)).toBe(true)
    expect(handler).toHaveBeenCalledTimes(1)
  })

  test('an interleaved 200 does not let the same burst fire twice', async () => {
    const handler = vi.fn()
    setSessionEndedHandler(handler)
    fetchMock
      .mockResolvedValueOnce(respond(401))
      .mockResolvedValueOnce(respond(200))
      .mockResolvedValueOnce(respond(401))
    await Promise.allSettled([request('/a'), request('/b'), request('/c')])
    expect(handler).toHaveBeenCalledTimes(1)
  })

  test('a stale 401 for the old token after re-login is ignored but still thrown', async () => {
    const handler = vi.fn()
    setSessionEndedHandler(handler)
    let release
    fetchMock.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(respond(401)) }))
    const pending = request('/slow') // sent with 'tok'
    localStorage.setItem('jwt_token', 'new-token') // user signed in again meanwhile
    release()
    await expect(pending).rejects.toMatchObject({ status: 401 })
    expect(handler).not.toHaveBeenCalled()
  })

  test('a 401 for a request sent without a token does not end a session', async () => {
    localStorage.removeItem('jwt_token')
    const handler = vi.fn()
    setSessionEndedHandler(handler)
    fetchMock.mockResolvedValueOnce(respond(401))
    await expect(request('/a')).rejects.toMatchObject({ status: 401 })
    expect(handler).not.toHaveBeenCalled()
  })

  test('a new session can end again after re-login', async () => {
    const handler = vi.fn()
    setSessionEndedHandler(handler)
    fetchMock.mockResolvedValue(respond(401))
    await request('/a').catch(() => {})
    localStorage.setItem('jwt_token', 'second')
    await request('/b').catch(() => {})
    expect(handler).toHaveBeenCalledTimes(2)
  })

  test('does not call the handler for other errors', async () => {
    const handler = vi.fn()
    setSessionEndedHandler(handler)
    fetchMock.mockResolvedValueOnce(respond(403)).mockResolvedValueOnce(respond(500))
    await request('/a').catch(() => {})
    await request('/b').catch(() => {})
    expect(handler).not.toHaveBeenCalled()
  })

  test('a 401 with no handler registered still throws', async () => {
    fetchMock.mockResolvedValueOnce(respond(401))
    await expect(request('/a')).rejects.toMatchObject({ status: 401 })
  })

  test('notifySessionEnded shares the once-per-token guard', async () => {
    const handler = vi.fn()
    setSessionEndedHandler(handler)
    notifySessionEnded()
    notifySessionEnded()
    fetchMock.mockResolvedValueOnce(respond(401))
    await request('/a').catch(() => {})
    expect(handler).toHaveBeenCalledTimes(1)
  })

  test('registering a handler re-arms the guard', () => {
    const first = vi.fn()
    const second = vi.fn()
    setSessionEndedHandler(first)
    notifySessionEnded()
    setSessionEndedHandler(second)
    notifySessionEnded()
    expect(first).toHaveBeenCalledTimes(1)
    expect(second).toHaveBeenCalledTimes(1)
  })
})

describe('form bodies', () => {
  test('FormData goes as it is, with no Content-Type of our own', async () => {
    localStorage.setItem('jwt_token', 'tok')
    const form = new FormData()
    form.append('file', new Blob(['x']), 'a.jpg')
    await request('/user/me/avatar', { method: 'PUT', body: form })
    const opts = fetchMock.mock.calls[0][1]
    expect(opts.body).toBe(form)
    expect(opts.headers).toEqual({ Authorization: 'Bearer tok' })
  })

  test('a 401 on an upload still ends the session', async () => {
    localStorage.setItem('jwt_token', 'tok')
    const handler = vi.fn()
    setSessionEndedHandler(handler)
    fetchMock.mockResolvedValueOnce(respond(401))
    await expect(request('/x', { method: 'PUT', body: new FormData() })).rejects.toMatchObject({ status: 401 })
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
