import { describe, expect, test, vi } from 'vitest'
import { Partial, replay } from '../replay'

const note = key => ({ key, data: { kind: 'NOTE', x: 0, y: 0, width: 200, height: 160, text: '', color: 'YELLOW' } })

/** A stand-in for useWhiteboard: what is there, and writes that add to it. */
function fake() {
  let next = 1000
  const wb = { items: [], shapes: [], arrows: [] }
  wb.addShapes = vi.fn(async sent => ({ shapes: sent.map(() => ({ id: next++ })) }))
  wb.addArrows = vi.fn(async sent => {
    if (sent.length > 100) throw Object.assign(new Error('Too many'), { status: 400 })
    return { arrows: sent.map(() => ({ id: next++ })) }
  })
  return wb
}
const objects = Array.from({ length: 30 }, (_, i) => note(`shape:${i + 1}`))
const arrows = Array.from({ length: 250 }, (_, i) => ({
  key: `arrow:${i + 1}`, from: `shape:${(i % 30) + 1}`, to: `shape:${((i + 1) % 30) + 1}`,
}))
const deletion = { type: 'delete', objects, arrows }

describe('bringing back many arrows', () => {
  test('sends them 100 at a time and maps every id', async () => {
    const wb = fake()
    const { ids } = await replay(wb, deletion, true)
    expect(wb.addArrows.mock.calls.map(c => c[0].length)).toEqual([100, 100, 50])
    expect(ids.size).toBe(280)
  })

  test('a failure part way keeps the ids made and the work left', async () => {
    const wb = fake()
    const send = wb.addArrows.getMockImplementation()
    wb.addArrows.mockImplementationOnce(send).mockRejectedValueOnce(new Error('offline'))
    const failure = await replay(wb, deletion, true).catch(err => err)

    expect(failure).toBeInstanceOf(Partial)
    expect(failure.cause.message).toBe('offline')
    expect(failure.ids.size).toBe(130)
    expect(failure.done.objects).toHaveLength(30)
    expect(failure.done.arrows).toHaveLength(100)
    expect(failure.rest.objects).toEqual([])
    expect(failure.rest.arrows).toHaveLength(150)
  })
})
