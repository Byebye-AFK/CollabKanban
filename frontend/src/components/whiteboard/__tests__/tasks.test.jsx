import { beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'

vi.mock('../../../api/whiteboardApi', async importOriginal => {
  const real = await importOriginal()
  return Object.fromEntries(Object.entries(real).map(([name, value]) =>
    [name, /^(parse|tasks|clean)|^MAX/.test(name) ? value : vi.fn()]))
})

import * as api from '../../../api/whiteboardApi'
import { addBox, conflict, deferred, fakeServer, liveChange, object, onBoard, placeOf, server, show, waiting } from './harness'

beforeEach(fakeServer)

const button = name => screen.getByRole('button', { name })
const second = { ...waiting, id: 5, name: 'Second', description: null, x: 0, y: 200 }

describe('reading', () => {
  test('shows the count, status chips, descriptions and who added a task', async () => {
    await show({ items: [
      waiting, onBoard(2, 'Old thing', 'DONE'), onBoard(3, 'Doing it', 'IN_PROGRESS'),
      onBoard(4, 'Odd', null, { card: { cardId: 44, title: 'Odd', columnName: 'Parked', status: null } }),
    ] })

    expect(screen.getByText('3 of 4 on the board')).toBeInTheDocument()
    expect(within(object('Card Old thing')).getByText('Done')).toHaveClass('is-done-status')
    expect(within(object('Card Doing it')).getByText('In progress')).toHaveClass('is-progress')
    expect(within(object('Card Odd')).getByText('Parked')).toBeInTheDocument()
    expect(within(object('Task Fix login')).getByText('Waiting')).toBeInTheDocument()
    expect(object('Task Fix login')).toHaveClass('is-waiting')
    expect(screen.getByText('Old thing')).toHaveClass('is-done')
    expect(screen.getByText('Safari only')).toBeInTheDocument()
    expect(within(object('Card Doing it')).getByText('Half way')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Ben' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Old thing' })).not.toBeInTheDocument()
    expect(button('Take Old thing off the whiteboard')).toHaveTextContent('Take off')
  })

  test('an empty canvas says what to do', async () => {
    await show({ items: [] })
    expect(screen.getByText(/Nothing here yet/)).toBeInTheDocument()
  })

  test('a card tile opens the card dialog, and Escape closes only that', async () => {
    const { user } = await show({ items: [onBoard(3, 'Doing it', 'IN_PROGRESS')] })
    await user.click(button('Open card Doing it'))
    expect(screen.getByRole('dialog', { name: 'Edit card' })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Doing it')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Edit card' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Whiteboard' })).toBeInTheDocument()
    act(() => object('Card Doing it').focus())
    await user.keyboard('{Enter}')
    expect(screen.getByRole('dialog', { name: 'Edit card' })).toBeInTheDocument()
  })
})

describe('adding', () => {
  test('Enter adds the task in view, keeps focus and announces it', async () => {
    const { user } = await show({ items: [] })
    await user.type(addBox(), 'Write docs{Enter}')

    expect(api.addTasks).toHaveBeenCalledWith(1, [{ name: 'Write docs', x: expect.any(Number), y: expect.any(Number) }])
    expect(await screen.findByRole('group', { name: 'Task Write docs' })).toBeInTheDocument()
    expect(addBox()).toHaveValue('')
    expect(addBox()).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('1 task added to the whiteboard.')
  })

  test('pasting a list adds every line in one request, none on top of another', async () => {
    const { user } = await show({ items: [] })
    await user.click(addBox())
    await user.paste('- One\n\n2. Two\n[ ] Three')

    expect(api.addTasks).toHaveBeenCalledTimes(1)
    const sent = api.addTasks.mock.calls[0][1]
    expect(sent.map(t => t.name)).toEqual(['One', 'Two', 'Three'])
    expect(new Set(sent.map(t => `${t.x},${t.y}`)).size).toBe(3)
  })

  test('too long a paste is explained and kept in the box', async () => {
    const { user } = await show({ items: [] })
    const text = Array.from({ length: 101 }, (_, i) => `Task ${i}`).join('\n')
    await user.click(addBox())
    await user.paste(text)

    expect(api.addTasks).not.toHaveBeenCalled()
    expect(addBox()).toHaveValue(text)
    expect(screen.getByRole('alert')).toHaveTextContent('up to 100 tasks')
  })

  test('a refused add shows why and loses nothing', async () => {
    api.addTasks.mockRejectedValue(conflict('The whiteboard is full'))
    const { user } = await show()
    await user.type(addBox(), 'Keep me{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('The whiteboard is full')
    expect(addBox()).toHaveValue('Keep me')
  })
})

describe('typing survives live refetches', () => {
  test('the add box keeps its text and focus', async () => {
    const { user } = await show()
    await user.type(addBox(), 'Still typ')
    await liveChange({ items: [waiting, onBoard(2, 'Someone else added', 'TODO')] })

    expect(object('Card Someone else added')).toBeInTheDocument()
    expect(addBox()).toHaveValue('Still typ')
    expect(addBox()).toHaveFocus()
  })

  test('an open edit form keeps its text and focus, even if the task is removed', async () => {
    const { user } = await show()
    await user.click(button('Edit Fix login'))
    const name = screen.getByRole('textbox', { name: 'Task name' })
    await user.type(name, ' now')
    await liveChange({ items: [{ ...waiting, name: 'Renamed elsewhere', version: 3 }] })
    expect(name).toHaveValue('Fix login now')
    expect(name).toHaveFocus()

    await liveChange({ items: [] })
    expect(name).toHaveValue('Fix login now')
    expect(name).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent('Someone else removed this task.')
  })
})

describe('pushing', () => {
  test('is disabled in flight, so a double click sends once', async () => {
    const answer = deferred()
    api.pushTask.mockReturnValue(answer.promise)
    const { user, onPushed } = await show()
    await user.dblClick(button('Push Fix login to To do'))

    expect(button('Push Fix login to To do')).toBeDisabled()
    expect(api.pushTask).toHaveBeenCalledTimes(1)
    const pushed = { ...onBoard(1, 'Fix login', 'TODO'), x: 0 }
    server.items = [pushed]
    await act(async () => answer.resolve({ item: pushed, card: {} }))

    expect(onPushed).toHaveBeenCalledTimes(1)
    expect(within(object('Card Fix login')).getByText('To do')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Fix login added to To do.')
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
  })

  test('a 409 shows the message and fetches again', async () => {
    api.pushTask.mockRejectedValue(conflict('Add a To do column first'))
    const { user, onPushed } = await show()
    api.getWhiteboard.mockClear()
    await user.click(button('Push Fix login to To do'))

    expect(await screen.findByRole('alert')).toHaveTextContent('Add a To do column first')
    expect(api.getWhiteboard).toHaveBeenCalled()
    expect(onPushed).toHaveBeenCalled()
  })
})

describe('editing and deleting', () => {
  test('saves only what changed, with the version, and returns focus', async () => {
    const { user } = await show()
    await user.click(button('Edit Fix login'))
    await user.clear(screen.getByRole('textbox', { name: 'Task description' }))
    await user.click(button('Save'))

    expect(api.updateTask).toHaveBeenCalledWith(1, { description: '', version: 2 })
    await waitFor(() => expect(button('Edit Fix login')).toHaveFocus())
  })

  test('a tab in an edited name is sent as a space', async () => {
    const { user } = await show()
    await user.click(button('Edit Fix login'))
    fireEvent.change(screen.getByRole('textbox', { name: 'Task name' }), { target: { value: 'Fix\t\tlogout' } })
    await user.click(button('Save'))
    expect(api.updateTask).toHaveBeenCalledWith(1, { name: 'Fix logout', version: 2 })
  })

  test('on a conflict keeps the text and can load the latest', async () => {
    const { user } = await show()
    await user.click(button('Edit Fix login'))
    const name = screen.getByRole('textbox', { name: 'Task name' })
    server.items = [{ ...waiting, name: 'Theirs', version: 3 }]
    await user.type(name, ' mine{Enter}')
    await liveChange({})

    const form = name.closest('form')
    expect(within(form).getByRole('alert')).toHaveTextContent('Someone else changed this')
    expect(name).toHaveValue('Fix login mine')
    await user.click(within(form).getByRole('button', { name: 'Load the latest' }))
    expect(name).toHaveValue('Theirs')
  })

  test('Escape in the form cancels the edit only', async () => {
    const { user } = await show()
    await user.click(button('Edit Fix login'))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('textbox', { name: 'Task name' })).not.toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Whiteboard' })).toBeInTheDocument()
    expect(button('Edit Fix login')).toHaveFocus()
  })

  test('a changed draft is not replaced by editing another task', async () => {
    const { user } = await show({ items: [waiting, second] })
    await user.click(button('Edit Fix login'))
    const other = button('Edit Second')
    expect(other).not.toHaveAttribute('aria-disabled')
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), ' now')
    await user.click(other)

    expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveValue('Fix login now')
    expect(other).toHaveAttribute('aria-disabled', 'true')
    expect(other).toHaveAccessibleDescription('Save or cancel the task you are editing first.')
  })

  test('delete takes a second click', async () => {
    const { user } = await show()
    await user.click(button('Delete Fix login'))
    expect(api.deleteTask).not.toHaveBeenCalled()
    await user.click(button('Confirm: Delete Fix login'))

    expect(api.deleteTask).toHaveBeenCalledWith(1)
    await waitFor(() => expect(addBox()).toHaveFocus())
  })

  test('taking a card off leaves the card alone', async () => {
    const { user } = await show({ items: [onBoard(3, 'Doing it', 'IN_PROGRESS')] })
    await user.click(button('Take Doing it off the whiteboard'))
    await user.click(button('Confirm: Take Doing it off the whiteboard'))
    expect(api.deleteTask).toHaveBeenCalledWith(3)
    expect(screen.getByRole('status')).toHaveTextContent('Doing it removed from the whiteboard.')
  })

  test('Clear finished appears only when something is done', async () => {
    const { user } = await show()
    expect(screen.queryByRole('button', { name: 'Clear finished' })).not.toBeInTheDocument()
    await liveChange({ items: [waiting, onBoard(2, 'Old', 'DONE')] })
    await user.click(button('Clear finished'))

    expect(api.clearFinishedTasks).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.queryByText('Old')).not.toBeInTheDocument())
  })
})

describe('focus is only moved if it is where the action left it', () => {
  test('after a slow save', async () => {
    const answer = deferred()
    api.updateTask.mockReturnValue(answer.promise)
    const { user } = await show()
    await user.click(button('Edit Fix login'))
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), ' now{Enter}')
    await user.click(addBox())
    await act(async () => answer.resolve({ ...waiting, name: 'Fix login now', version: 3 }))

    expect(screen.queryByRole('textbox', { name: 'Task name' })).not.toBeInTheDocument()
    expect(addBox()).toHaveFocus()
  })

  test('after a slow Clear finished', async () => {
    const answer = deferred()
    api.clearFinishedTasks.mockReturnValue(answer.promise)
    const { user } = await show({ items: [waiting, onBoard(2, 'Old', 'DONE')] })
    await user.click(button('Clear finished'))
    act(() => button('Close').focus())
    server.items = [waiting]
    await act(async () => answer.resolve({ removed: 1 }))

    expect(button('Close')).toHaveFocus()
  })
})

describe('the message', () => {
  const refusePush = async () => {
    const already = { ...onBoard(1, 'Fix login', 'TODO'), x: 0 }
    api.pushTask.mockImplementation(async () => {
      server.items = [already, second]
      throw conflict('This task is already on the board')
    })
    const shown = await show({ items: [waiting, second] })
    await shown.user.click(button('Push Fix login to To do'))
    expect(await screen.findByRole('alert')).toHaveTextContent('already on the board')
    return { ...shown, already }
  }

  test('can be dismissed', async () => {
    const { user } = await refusePush()
    await user.click(button('Dismiss message'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('stays through an unrelated change or a move, and goes when its task changes', async () => {
    const { already } = await refusePush()
    await liveChange({ items: [{ ...already, x: 50 }, { ...second, name: 'Other' }] })
    expect(screen.getByRole('alert')).toBeInTheDocument()
    expect(placeOf(object('Card Fix login')).x).toBe(50)

    await liveChange({ items: [{ ...already, card: { ...already.card, status: 'DONE' } }, second] })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('goes when its task is removed', async () => {
    await refusePush()
    await liveChange({ items: [second] })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('goes on the next successful action, leaving the add box error alone', async () => {
    const { user } = await refusePush()
    await user.click(addBox())
    await user.paste(`${'a'.repeat(256)}\nb`)
    await user.click(button('Delete Second'))
    await user.click(button('Confirm: Delete Second'))

    await waitFor(() => expect(screen.queryByText('This task is already on the board')).not.toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent('longer than 255')
  })
})
