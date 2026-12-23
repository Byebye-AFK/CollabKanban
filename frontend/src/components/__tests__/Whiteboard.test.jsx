import React from 'react'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

vi.mock('../../api/whiteboardApi', async importOriginal => ({
  ...await importOriginal(),
  getWhiteboard: vi.fn(),
  addTasks: vi.fn(),
  updateTask: vi.fn(),
  deleteTask: vi.fn(),
  pushTask: vi.fn(),
  clearFinishedTasks: vi.fn(),
}))

import * as api from '../../api/whiteboardApi'
import { useWhiteboard } from '../../hooks/useWhiteboard'
import Whiteboard from '../Whiteboard'

const waiting = {
  id: 1, name: 'Fix login', description: 'Safari only', card: null, version: 2,
  createdBy: { userId: 2, userName: 'Ben', avatarPath: null },
}
const onBoard = (id, title, status, columnName = 'Review') => ({
  id, name: title, description: null, version: 0, createdBy: null,
  card: { cardId: id + 40, title, columnId: 3, columnName, status },
})
const conflict = message => Object.assign(new Error(message), { status: 409 })

let server
let board

function Harness({ canEdit, onPushed }) {
  board = useWhiteboard(1)
  return board.available
    ? <Whiteboard boardId={1} whiteboard={board} canEdit={canEdit} onPushed={onPushed} />
    : null
}

async function show({ items = [waiting], canEdit = true } = {}) {
  server = items
  const onPushed = vi.fn()
  render(<Harness canEdit={canEdit} onPushed={onPushed} />)
  await screen.findByRole('region', { name: 'Whiteboard' })
  return { onPushed, user: userEvent.setup() }
}

/** What a broadcast does: the server changed, and the list is fetched again. */
const liveChange = items => act(async () => { server = items; await board.refresh() })

const box = () => screen.getByRole('textbox', { name: 'Add tasks, one per line' })

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  api.getWhiteboard.mockImplementation(async () => ({ items: server, limit: 200 }))
  api.addTasks.mockImplementation(async (_, tasks) => {
    const items = tasks.map((t, i) => ({ id: 100 + server.length + i, name: t.name, card: null, version: 0 }))
    server = [...server, ...items]
    return { items }
  })
})

describe('reading', () => {
  test('shows the count, status labels and who added a task', async () => {
    await show({ items: [
      waiting, onBoard(2, 'Old thing', 'DONE'), onBoard(3, 'Doing it', 'IN_PROGRESS'), onBoard(4, 'Odd', null, 'Parked'),
    ] })

    expect(screen.getByText('3 of 4 on the board')).toBeInTheDocument()
    expect(screen.getByText('Done')).toBeInTheDocument()
    expect(screen.getByText('In progress')).toBeInTheDocument()
    expect(screen.getByText('Parked')).toBeInTheDocument()
    expect(screen.getByText('Old thing')).toHaveClass('is-done')
    expect(screen.getByText('Safari only')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: 'Ben' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Edit Old thing' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Take Old thing off the whiteboard' })).toBeInTheDocument()
  })

  test('a viewer sees the list and no controls but the fold', async () => {
    await show({ items: [waiting, onBoard(2, 'Old', 'DONE')], canEdit: false })

    expect(screen.getByText('Fix login')).toBeInTheDocument()
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })

  test('folds, remembers it, and keeps what was typed', async () => {
    const { user } = await show()
    await user.type(box(), 'half a thought')
    const fold = screen.getByRole('button', { name: 'Whiteboard' })
    await user.click(fold)

    expect(fold).toHaveAttribute('aria-expanded', 'false')
    expect(localStorage.getItem('kanban_whiteboard_folded')).toBe('{"1":true}')
    await user.click(fold)
    expect(box()).toHaveValue('half a thought')
  })
})

describe('adding', () => {
  test('Enter adds the task, keeps focus and announces it', async () => {
    const { user } = await show({ items: [] })
    await user.type(box(), 'Write docs{Enter}')

    expect(api.addTasks).toHaveBeenCalledWith(1, [{ name: 'Write docs' }])
    expect(await screen.findByText('Write docs')).toBeInTheDocument()
    expect(box()).toHaveValue('')
    expect(box()).toHaveFocus()
    expect(screen.getByRole('status')).toHaveTextContent('1 task added to the whiteboard.')
  })

  test('pasting a list adds every line in one request', async () => {
    const { user } = await show({ items: [] })
    await user.click(box())
    await user.paste('- One\n\n2. Two\n[ ] Three')

    expect(api.addTasks).toHaveBeenCalledTimes(1)
    expect(api.addTasks).toHaveBeenCalledWith(1, [{ name: 'One' }, { name: 'Two' }, { name: 'Three' }])
  })

  test('too long a paste is explained and kept in the box', async () => {
    const { user } = await show({ items: [] })
    const text = Array.from({ length: 101 }, (_, i) => `Task ${i}`).join('\n')
    await user.click(box())
    await user.paste(text)

    expect(api.addTasks).not.toHaveBeenCalled()
    expect(box()).toHaveValue(text)
    expect(screen.getByRole('alert')).toHaveTextContent('up to 100 tasks')
  })

  test('a refused add shows why and loses nothing', async () => {
    api.addTasks.mockRejectedValue(conflict('The whiteboard is full'))
    const { user } = await show()
    await user.type(box(), 'Keep me{Enter}')

    expect(await screen.findByRole('alert')).toHaveTextContent('The whiteboard is full')
    expect(box()).toHaveValue('Keep me')
  })
})

describe('typing survives live refetches', () => {
  test('the add box keeps its text and focus', async () => {
    const { user } = await show()
    await user.type(box(), 'Still typ')
    await liveChange([waiting, onBoard(2, 'Someone else added', 'TODO')])

    expect(screen.getByText('Someone else added')).toBeInTheDocument()
    expect(box()).toHaveValue('Still typ')
    expect(box()).toHaveFocus()
  })

  test('an open edit form keeps its text and focus, even if the task is removed', async () => {
    const { user } = await show()
    await user.click(screen.getByRole('button', { name: 'Edit Fix login' }))
    const name = screen.getByRole('textbox', { name: 'Task name' })
    await user.type(name, ' now')
    await liveChange([{ ...waiting, name: 'Renamed elsewhere', version: 3 }])
    expect(name).toHaveValue('Fix login now')
    expect(name).toHaveFocus()

    await liveChange([])
    expect(name).toHaveValue('Fix login now')
    expect(name).toHaveFocus()
    expect(screen.getByRole('alert')).toHaveTextContent('removed this task')
  })
})

describe('pushing', () => {
  test('is disabled in flight, so a double click sends once', async () => {
    let answer
    api.pushTask.mockReturnValue(new Promise(resolve => { answer = resolve }))
    const { user, onPushed } = await show()
    const button = screen.getByRole('button', { name: 'Push Fix login to To do' })
    await user.dblClick(button)

    expect(button).toBeDisabled()
    expect(api.pushTask).toHaveBeenCalledTimes(1)
    const pushed = onBoard(1, 'Fix login', 'TODO', 'To do')
    server = [pushed]
    await act(async () => answer({ item: pushed, card: {} }))

    expect(onPushed).toHaveBeenCalledTimes(1)
    expect(screen.getByText('To do')).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Fix login added to To do.')
  })

  test('a 409 shows the message and fetches again', async () => {
    api.pushTask.mockRejectedValue(conflict('Add a To do column first'))
    const { user, onPushed } = await show()
    api.getWhiteboard.mockClear()
    await user.click(screen.getByRole('button', { name: 'Push Fix login to To do' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Add a To do column first')
    expect(api.getWhiteboard).toHaveBeenCalled()
    expect(onPushed).toHaveBeenCalled()
  })
})

describe('editing and deleting', () => {
  test('saves only what changed, with the version', async () => {
    api.updateTask.mockImplementation(async () => {
      server = [{ ...waiting, description: null, version: 3 }]
      return server[0]
    })
    const { user } = await show()
    await user.click(screen.getByRole('button', { name: 'Edit Fix login' }))
    await user.clear(screen.getByRole('textbox', { name: 'Task description' }))
    await user.click(screen.getByRole('button', { name: 'Save' }))

    expect(api.updateTask).toHaveBeenCalledWith(1, { description: '', version: 2 })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit Fix login' })).toHaveFocus())
  })

  test('on a conflict keeps the text and can load the latest', async () => {
    api.updateTask.mockRejectedValue(conflict('Someone else changed this task'))
    const { user } = await show()
    await user.click(screen.getByRole('button', { name: 'Edit Fix login' }))
    const name = screen.getByRole('textbox', { name: 'Task name' })
    await user.type(name, ' mine{Enter}')
    server = [{ ...waiting, name: 'Theirs', version: 3 }]
    await liveChange(server)

    const form = name.closest('form')
    expect(within(form).getByRole('alert')).toHaveTextContent('Someone else changed this task')
    expect(name).toHaveValue('Fix login mine')
    await user.click(within(form).getByRole('button', { name: 'Load the latest' }))
    expect(name).toHaveValue('Theirs')
  })

  test('delete takes a second click', async () => {
    api.deleteTask.mockImplementation(async () => { server = [] })
    const { user } = await show()
    await user.click(screen.getByRole('button', { name: 'Delete Fix login' }))
    expect(api.deleteTask).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: 'Confirm: Delete Fix login' }))

    expect(api.deleteTask).toHaveBeenCalledWith(1)
    await waitFor(() => expect(box()).toHaveFocus())
  })

  test('Clear finished appears only when something is done', async () => {
    api.clearFinishedTasks.mockImplementation(async () => { server = [waiting] })
    const { user } = await show()
    expect(screen.queryByRole('button', { name: 'Clear finished' })).not.toBeInTheDocument()
    await liveChange([waiting, onBoard(2, 'Old', 'DONE')])
    await user.click(screen.getByRole('button', { name: 'Clear finished' }))

    expect(api.clearFinishedTasks).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.queryByText('Old')).not.toBeInTheDocument())
  })
})

const second = { ...waiting, id: 5, name: 'Second', description: null }
const deferred = () => {
  let resolve, reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('a tab in an edited name is sent as a space', async () => {
  api.updateTask.mockResolvedValue(waiting)
  const { user } = await show()
  await user.click(screen.getByRole('button', { name: 'Edit Fix login' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Task name' }), { target: { value: 'Fix\t\tlogout' } })
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(api.updateTask).toHaveBeenCalledWith(1, { name: 'Fix logout', version: 2 })
})

test('a changed draft is not replaced by editing another task', async () => {
  const { user } = await show({ items: [waiting, second] })
  await user.click(screen.getByRole('button', { name: 'Edit Fix login' }))
  const other = screen.getByRole('button', { name: 'Edit Second' })
  expect(other).not.toHaveAttribute('aria-disabled')
  await user.type(screen.getByRole('textbox', { name: 'Task name' }), ' now')
  await user.click(other)

  expect(screen.getByRole('textbox', { name: 'Task name' })).toHaveValue('Fix login now')
  expect(other).toHaveAttribute('aria-disabled', 'true')
  expect(other).toHaveAccessibleDescription('Save or cancel the task you are editing first.')
})

describe('focus is only moved if it is where the action left it', () => {
  test('after a slow save', async () => {
    const answer = deferred()
    api.updateTask.mockReturnValue(answer.promise)
    const { user } = await show()
    await user.click(screen.getByRole('button', { name: 'Edit Fix login' }))
    await user.type(screen.getByRole('textbox', { name: 'Task name' }), ' now{Enter}')
    await user.click(box())
    await act(async () => answer.resolve({ ...waiting, name: 'Fix login now', version: 3 }))

    expect(screen.queryByRole('textbox', { name: 'Task name' })).not.toBeInTheDocument()
    expect(box()).toHaveFocus()
  })

  test('after a slow Clear finished', async () => {
    const answer = deferred()
    api.clearFinishedTasks.mockReturnValue(answer.promise)
    const { user } = await show({ items: [waiting, onBoard(2, 'Old', 'DONE')] })
    await user.click(screen.getByRole('button', { name: 'Clear finished' }))
    const fold = screen.getByRole('button', { name: 'Whiteboard' })
    act(() => fold.focus())
    server = [waiting]
    await act(async () => answer.resolve({ removed: 1 }))

    expect(fold).toHaveFocus()
  })
})

describe('the panel error', () => {
  const refusePush = async () => {
    const already = onBoard(1, 'Fix login', 'TODO', 'To do')
    api.pushTask.mockImplementation(async () => {
      server = [already, second]
      throw conflict('This task is already on the board')
    })
    const shown = await show({ items: [waiting, second] })
    await shown.user.click(screen.getByRole('button', { name: 'Push Fix login to To do' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already on the board')
    return { ...shown, already }
  }

  test('shows while folded', async () => {
    api.clearFinishedTasks.mockRejectedValue(new Error('No connection'))
    const { user } = await show({ items: [onBoard(2, 'Old', 'DONE')] })
    await user.click(screen.getByRole('button', { name: 'Whiteboard' }))
    await user.click(screen.getByRole('button', { name: 'Clear finished' }))

    expect(await screen.findByRole('alert')).toBeVisible()
  })

  test('can be dismissed', async () => {
    const { user } = await refusePush()
    await user.click(screen.getByRole('button', { name: 'Dismiss message' }))

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('stays through an unrelated change, and goes when its task changes or goes away', async () => {
    const { already } = await refusePush()
    await liveChange([already, { ...second, name: 'Other' }])
    expect(screen.getByRole('alert')).toBeInTheDocument()

    await liveChange([{ ...already, card: { ...already.card, status: 'DONE' } }, second])
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('goes when its task is removed', async () => {
    await refusePush()
    await liveChange([second])

    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  test('goes on the next successful action, leaving the add box error alone', async () => {
    const { user } = await refusePush()
    await user.click(box())
    await user.paste(`${'a'.repeat(256)}\nb`)
    api.deleteTask.mockImplementation(async () => { server = [server[0]] })
    await user.click(screen.getByRole('button', { name: 'Delete Second' }))
    await user.click(screen.getByRole('button', { name: 'Confirm: Delete Second' }))

    await waitFor(() => expect(screen.queryByText('This task is already on the board')).not.toBeInTheDocument())
    expect(screen.getByRole('alert')).toHaveTextContent('longer than 255')
  })
})
