import { beforeEach, describe, expect, test, vi } from 'vitest'
import { screen, within } from '@testing-library/react'

vi.mock('../../../api/whiteboardApi', async importOriginal => {
  const real = await importOriginal()
  return Object.fromEntries(Object.entries(real).map(([name, value]) =>
    [name, /^(parse|tasks|clean)|^MAX/.test(name) ? value : vi.fn()]))
})

import * as api from '../../../api/whiteboardApi'
import { conflict, fakeServer, object, onBoard, placeOf, show } from './harness'

beforeEach(fakeServer)

const open = async (options) => {
  const shown = await show(options)
  await shown.user.click(screen.getByRole('button', { name: 'Add cards' }))
  return { ...shown, dialog: screen.getByRole('dialog', { name: 'Add cards' }) }
}
const titles = dialog => within(dialog).queryAllByRole('checkbox').map(c => c.closest('label').textContent)

describe('the card picker', () => {
  test('lists the cards not already here, and searches them', async () => {
    const { user, dialog } = await open({ items: [onBoard(3, 'Doing it', 'IN_PROGRESS')] })
    expect(titles(dialog)).toEqual(['DocsReady', 'ReleaseReady'])
    await user.type(within(dialog).getByRole('searchbox', { name: 'Search cards' }), 'rel')
    expect(titles(dialog)).toEqual(['ReleaseReady'])
    await user.type(within(dialog).getByRole('searchbox'), 'zzz')
    expect(within(dialog).getByText('No cards match.')).toBeInTheDocument()
  })

  test('places several in a tidy grid, clear of what is there', async () => {
    const { user, dialog } = await open({ items: [] })
    await user.click(within(dialog).getByRole('checkbox', { name: /Docs/ }))
    await user.click(within(dialog).getByRole('checkbox', { name: /Release/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Add 2 cards' }))

    expect(api.addCards).toHaveBeenCalledTimes(1)
    const [a, b] = api.addCards.mock.calls[0][1]
    expect([a.cardId, b.cardId]).toEqual([41, 77])
    expect(b.x - a.x).toBeGreaterThanOrEqual(240)
    expect(b.y).toBe(a.y)
    expect(screen.queryByRole('dialog', { name: 'Add cards' })).not.toBeInTheDocument()
    expect(placeOf(object('Card Card 41'))).toEqual({ x: a.x, y: a.y })
    expect(screen.getByRole('status')).toHaveTextContent('2 cards added to the whiteboard.')
  })

  test('a refusal keeps the dialog and the choice', async () => {
    api.addCards.mockRejectedValue(conflict('That card is already on the whiteboard'))
    const { user, dialog } = await open({ items: [] })
    await user.click(within(dialog).getByRole('checkbox', { name: /Docs/ }))
    await user.click(within(dialog).getByRole('button', { name: 'Add 1 card' }))

    expect(within(dialog).getByRole('alert')).toHaveTextContent('already on the whiteboard')
    expect(within(dialog).getByRole('checkbox', { name: /Docs/ })).toBeChecked()
  })

  test('says when every card is already here, and Escape closes only the picker', async () => {
    const items = [41, 77, 43].map((cardId, i) => onBoard(i + 1, `C${cardId}`, 'TODO', {
      card: { cardId, title: `C${cardId}`, status: 'TODO' },
    }))
    const { user, dialog } = await open({ items })
    expect(within(dialog).getByText('Every card on this board is already on the whiteboard.')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Add cards' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Whiteboard' })).toBeInTheDocument()
  })
})
