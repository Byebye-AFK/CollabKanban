import React from 'react'
import { describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CardModal from '../CardModal'
import KanbanBoard from '../KanbanBoard'

const people = [{ userId: 1, name: 'Ana' }, { userId: 2, name: 'Ben' }]
const card = { cardId: 9, title: 'Docs', description: 'Write them', assignedTo: 2, assignedToName: 'Ben', version: 4, position: 1 }
const title = () => screen.getByRole('textbox', { name: 'Title' })
const assignee = () => screen.getByRole('combobox', { name: 'Assignee' })

const show = (props) => {
  const onSubmit = vi.fn().mockResolvedValue({})
  const onClose = vi.fn()
  render(<CardModal columnId={3} columnName="To do" status="todo" people={people} onSubmit={onSubmit} onClose={onClose} {...props} />)
  return { onSubmit, onClose }
}

describe('CardModal', () => {
  test('creates a card with a picked assignee', async () => {
    const { onSubmit } = show()
    expect([...assignee().options].map(o => o.text)).toEqual(['Unassigned', 'Ana', 'Ben'])
    expect(title()).toHaveAttribute('maxlength', '255')
    await userEvent.type(title(), 'New thing')
    await userEvent.selectOptions(assignee(), '1')
    await userEvent.click(screen.getByRole('button', { name: 'Create card' }))

    expect(onSubmit).toHaveBeenCalledWith({ title: 'New thing', description: '', columnId: 3, assignedTo: 1 })
  })

  test('sends only the changed fields with the version', async () => {
    const { onSubmit, onClose } = show({ card })
    await userEvent.type(title(), ' v2')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(onSubmit).toHaveBeenCalledWith(9, { title: 'Docs v2', version: 4 })
    expect(onClose).toHaveBeenCalled()
  })

  test('unassigns with null and clears the description', async () => {
    const { onSubmit } = show({ card })
    await userEvent.selectOptions(assignee(), '')
    await userEvent.clear(screen.getByRole('textbox', { name: 'Description' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(onSubmit).toHaveBeenCalledWith(9, { description: '', assignedTo: null, version: 4 })
  })

  test('sends nothing when nothing changed', async () => {
    const { onSubmit, onClose } = show({ card })
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(onClose).toHaveBeenCalled()
  })

  test('on a conflict keeps the text and offers the latest', async () => {
    const onSubmit = vi.fn().mockRejectedValueOnce(Object.assign(new Error('stale'), { status: 409 })).mockResolvedValue({})
    const onReload = vi.fn().mockResolvedValue({ ...card, title: 'Theirs', version: 5 })
    show({ card, onSubmit, onReload })
    await userEvent.type(title(), ' mine')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Someone else changed this card')
    expect(title()).toHaveValue('Docs mine')
    await userEvent.click(screen.getByRole('button', { name: 'Load the latest' }))
    expect(title()).toHaveValue('Theirs')
    await userEvent.type(title(), '!')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onSubmit).toHaveBeenLastCalledWith(9, { title: 'Theirs!', version: 5 })
  })

  test('is read-only for viewers', () => {
    show({ card, readOnly: true })

    expect(title()).toHaveAttribute('readonly')
    expect(assignee()).toBeDisabled()
    expect(assignee()).toHaveValue('2')
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument()
  })
})

describe('opening a card from the board', () => {
  const column = (id, cards) => ({ columnId: id, name: `Col ${id}`, type: 'TODO', position: id, cards })
  const stage = (columns, props) => (
    <KanbanBoard board={{ name: 'Sprint', columns }} columns={columns} people={people} onEditCard={vi.fn()} {...props} />
  )
  const theCard = () => screen.getByRole('group', { name: /Docs/ })

  test('by click or Enter, but not by the delete button', async () => {
    const onDeleteCard = vi.fn()
    render(stage([column(1, [card])], { onDeleteCard }))
    await userEvent.click(screen.getByRole('button', { name: 'Delete card' }))
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete card' }))
    expect(onDeleteCard).toHaveBeenCalledWith(9, 1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await userEvent.click(screen.getByText('Docs'))
    expect(screen.getByRole('dialog', { name: 'Edit card' })).toBeInTheDocument()
    expect(title()).toHaveFocus()
    await userEvent.keyboard('{Escape}')

    fireEvent.keyDown(theCard(), { key: 'Enter' })
    expect(screen.getByRole('dialog', { name: 'Edit card' })).toBeInTheDocument()
  })

  test('keeps what is typed when the card changes and moves column', async () => {
    const { rerender } = render(stage([column(1, [card]), column(2, [])]))
    await userEvent.click(screen.getByText('Docs'))
    await userEvent.type(title(), ' mine')
    rerender(stage([column(1, []), column(2, [{ ...card, title: 'Theirs', version: 5 }])]))

    expect(title()).toHaveValue('Docs mine')
    expect(title()).toHaveFocus()
  })

  test('not offered without editing support', async () => {
    render(stage([column(1, [card])], { onEditCard: undefined }))
    await userEvent.click(screen.getByText('Docs'))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: /Docs/ })).not.toBeInTheDocument()
  })
})

test('a title with tabs is cleaned before it is sent, created or edited', async () => {
  const created = show()
  fireEvent.change(title(), { target: { value: 'One\ttwo' } })
  await userEvent.click(screen.getByRole('button', { name: 'Create card' }))
  expect(created.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ title: 'One two' }))
  cleanup()

  const edited = show({ card })
  fireEvent.change(title(), { target: { value: 'Docs\t\tmore' } })
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(edited.onSubmit).toHaveBeenCalledWith(9, { title: 'Docs more', version: 4 })
})

test('the open card form survives someone deleting the last column', async () => {
  const columns = [{ columnId: 1, name: 'Col', type: 'TODO', position: 1, cards: [card] }]
  const stage = list => <KanbanBoard board={{ name: 'Sprint', columns: list }} columns={list} onEditCard={vi.fn()} />
  const { rerender } = render(stage(columns))
  await userEvent.click(screen.getByText('Docs'))
  await userEvent.type(title(), ' mine')

  rerender(stage([]))

  expect(screen.getByText('This board is empty')).toBeInTheDocument()
  expect(title()).toHaveValue('Docs mine')
  expect(title()).toHaveFocus()
})
