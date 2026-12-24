import { describe, expect, test } from 'vitest'
import { emptyHistory, forget, identify, record, remap, strip, takeFrom } from '../history'

const entry = key => ({ type: 'layout', changes: [{ key }] })

describe('history', () => {
  test('a new action clears what could be redone, and only so much is kept', () => {
    let history = { undo: [], redo: [entry('item:1')] }
    for (let i = 0; i < 150; i += 1) history = record(history, entry(`item:${i}`))
    expect(history.redo).toEqual([])
    expect(history.undo).toHaveLength(100)
    expect(history.undo.at(-1).changes[0].key).toBe('item:149')
  })

  test('takes the newest, and forgets one that never happened', () => {
    const a = identify(entry('item:1'))
    const b = identify(entry('item:2'))
    const history = record(record(emptyHistory(), a), b)
    expect(takeFrom(history, 'undo')).toEqual([b, { undo: [a], redo: [] }])
    expect(takeFrom(history, 'redo')[0]).toBeUndefined()
    expect(forget(history, a.id).undo).toEqual([b])
    // Still found after its keys have been remapped.
    expect(forget(remap(history, new Map([['item:1', 'item:9']])), a.id).undo).toHaveLength(1)
  })

  test('a pushed task is taken out of what would delete or rename it, but not of moves', () => {
    const history = record(record(record(emptyHistory(),
      { type: 'create', objects: [{ key: 'item:1' }], arrows: [] }),
    { type: 'edit', changes: [{ key: 'item:1' }, { key: 'item:2' }] }),
    entry('item:1'))
    expect(strip(history, 'item:1').undo.map(e => [e.type, e.changes ?? e.objects])).toEqual([
      ['edit', [{ key: 'item:2' }]], ['layout', [{ key: 'item:1' }]],
    ])
  })

  test('new ids are carried through every entry', () => {
    const history = {
      undo: [entry('shape:1'), { type: 'create', objects: [{ key: 'shape:1' }], arrows: [{ key: 'arrow:3', from: 'shape:1', to: 'item:1' }] }],
      redo: [entry('arrow:3')],
    }
    const next = remap(history, new Map([['shape:1', 'shape:9'], ['arrow:3', 'arrow:8']]))
    expect(next.undo[0].changes[0].key).toBe('shape:9')
    expect(next.undo[1]).toMatchObject({ objects: [{ key: 'shape:9' }], arrows: [{ key: 'arrow:8', from: 'shape:9', to: 'item:1' }] })
    expect(next.redo[0].changes[0].key).toBe('arrow:8')
  })
})
