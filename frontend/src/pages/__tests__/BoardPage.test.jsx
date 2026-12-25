import React from 'react'
import { describe, test, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

const state = { board: null }
const noop = () => {}
const loads = vi.fn()
const connects = vi.fn()
const moves = vi.fn()
const cardDeletes = vi.fn()
const columnDeletes = vi.fn()

vi.mock('../../hooks/useBoard', () => ({
  useBoard: () => ({
    board: state.board,
    loading: false,
    error: null,
    isLive: true,
    loadBoard: loads,
    connectBoardSocket: connects,
    disconnectBoardSocket: noop,
    addColumn: noop,
    addCard: noop,
    moveCard: moves,
    deleteCard: cardDeletes,
    deleteColumn: columnDeletes,
    editCard: noop,
    changeColumnType: noop,
    setKanbanMode: noop,
  }),
}))

// An older backend unless a test says otherwise: no whiteboard.
vi.mock('../../api/whiteboardApi', async importOriginal => ({
  ...await importOriginal(),
  getWhiteboard: vi.fn(),
}))

import BoardPage from '../BoardPage'
import { getWhiteboard } from '../../api/whiteboardApi'
import { setGuideSeen } from '../../api/guideApi'

const sara = { userId: 11, name: 'Sara Nolan', email: 'sara@example.com' }

const workspace = (caps = {}) => ({
  workspaceId: 1,
  name: 'Product Core',
  isManager: false,
  people: [sara],
  members: ['Sara Nolan'],
  teams: [{ id: 7, name: 'Design', memberCount: 1, members: [sara], capabilities: caps }],
  boards: [],
})

const board = (flags) => ({
  boardId: 5,
  name: 'Sprint',
  teamId: 7,
  teamSize: 1,
  kanbanMode: false,
  columns: [{ columnId: 1, name: 'Ready', type: 'TODO', position: 1, cards: [{ cardId: 100, title: 'Docs', position: 0 }] }],
  ...flags,
})

const renderPage = (flags, caps) => {
  state.board = board(flags)
  return render(<BoardPage boardId={5} boardName="Sprint" workspace={workspace(caps)} user={{ name: 'x' }} />)
}

beforeEach(() => {
  state.board = null
  // Unanswered, so tests that are not about it see no late updates.
  getWhiteboard.mockReset().mockReturnValue(new Promise(() => {}))
})

const empty = { items: [], limit: 200, shapes: [], arrows: [], shapeLimit: 300, arrowLimit: 500 }
const olderBackend = () => getWhiteboard.mockRejectedValue(Object.assign(new Error('Not found'), { status: 404 }))

describe('BoardPage permissions', () => {
  test('an editor sees edit controls and no View only badge', () => {
    renderPage({ canEdit: true, canManage: false, myRole: 'MEMBER' })

    expect(screen.queryByText('View only')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Column' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add card to Ready' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Kanban rules' })).toBeInTheDocument()
  })

  test('when canEdit is false the board is read-only with a View only badge', () => {
    const { container } = renderPage({ canEdit: false, canManage: false, myRole: 'VIEWER' })

    expect(screen.getByText('View only')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Column' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add card to/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete card' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Kanban rules' })).not.toBeInTheDocument()
    expect(container.querySelector('.brd-card')).toHaveAttribute('draggable', 'false')
  })

  test('missing flags mean read-only', () => {
    renderPage({})

    expect(screen.getByText('View only')).toBeInTheDocument()
  })

  test('the Delete button is there only when canManage is true', () => {
    const { unmount } = renderPage({ canEdit: true, canManage: true })
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
    unmount()

    renderPage({ canEdit: true, canManage: false })
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  test('Add people is disabled with its reason when the team cannot be managed', () => {
    renderPage({ canEdit: true }, { canManageTeam: false })

    const add = screen.getByRole('button', { name: 'Add people' })
    expect(add).toHaveAttribute('aria-disabled', 'true')
    expect(add).toHaveAccessibleDescription('Only Team Leaders and workspace managers can add people')
  })

  test('Add people is enabled when the team can be managed', () => {
    renderPage({ canEdit: true }, { canManageTeam: true })

    expect(screen.getByRole('button', { name: 'Add people' })).toBeEnabled()
  })
})

describe('BoardPage sharing', () => {
  test('a board you can share shows the invite button, which opens the dialog', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [] })))
    renderPage({ canEdit: true, canShare: true, canInviteDirectly: true, grantableRoles: ['MEMBER', 'VIEWER'] })
    await userEvent.click(screen.getByRole('button', { name: 'Invite to team Design' }))
    expect(await screen.findByRole('dialog', { name: 'Invite to team Design' })).toBeInTheDocument()
    vi.unstubAllGlobals()
  })

  test('no invite button without canShare', () => {
    renderPage({ canEdit: true, canShare: false })
    expect(screen.queryByRole('button', { name: /Invite to team/ })).not.toBeInTheDocument()
  })

  test('no invite button when the flag is missing', () => {
    renderPage({ canEdit: true })
    expect(screen.queryByRole('button', { name: /Invite to team/ })).not.toBeInTheDocument()
  })
})

describe('BoardPage guide', () => {
  beforeEach(() => { olderBackend() })

  const twoColumns = { canEdit: true, columns: [
    { columnId: 1, name: 'Ready', type: 'TODO', position: 1, cards: [{ cardId: 100, title: 'Docs', position: 0 }] },
    { columnId: 2, name: 'Done', type: 'DONE', position: 2, cards: [] },
  ] }
  const show = (flags, email) => {
    state.board = board(flags)
    return render(<BoardPage boardId={5} workspace={workspace()} user={{ name: 'x', email }} />)
  }

  test('shows how to move a card once, on the first board with somewhere to move it', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    const { unmount } = show(twoColumns, 'g1@x.io')
    expect(await screen.findByRole('dialog', { name: 'Move a card' })).toBeInTheDocument()
    expect(screen.getByTestId('guide-drag')).toHaveTextContent('Docs')
    await userEvent.click(screen.getByRole('button', { name: 'Got it' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    unmount()
    show(twoColumns, 'g1@x.io')
    await act(async () => {})
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('starts with the whiteboard for an editor who has one', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    getWhiteboard.mockResolvedValue(empty)
    show(twoColumns, 'g3@x.io')
    expect(await screen.findByRole('dialog', { name: 'Put everything on the whiteboard' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(screen.getByRole('dialog', { name: 'Move a card' })).toBeInTheDocument()
  })

  test('someone who has seen the board guide is not shown the new step', async () => {
    getWhiteboard.mockResolvedValue(empty)
    setGuideSeen({ email: 'g4@x.io' }, 'board')
    show(twoColumns, 'g4@x.io')
    expect(await screen.findByRole('button', { name: 'Whiteboard' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  test('waits when there is no second column, no saved card, or no permission', async () => {
    const { unmount } = show({ canEdit: true }, 'g2@x.io')
    await act(async () => {})
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    unmount()
    const saving = { ...twoColumns, columns: twoColumns.columns.map(c => ({ ...c, cards: c.cards.map(x => ({ ...x, _isOptimistic: true })) })) }
    const second = show(saving, 'g2@x.io')
    await act(async () => {})
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    second.unmount()
    show({ ...twoColumns, canEdit: false }, 'g2@x.io')
    await act(async () => {})
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('BoardPage whiteboard', () => {
  const button = () => screen.queryByRole('button', { name: 'Whiteboard' })

  test('an older backend shows no whiteboard, no error and no card editing', async () => {
    olderBackend()
    renderPage({ canEdit: true })
    await act(async () => {})

    expect(button()).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(document.querySelector('.brd-card')).not.toHaveAttribute('tabindex')
  })

  test('a backend with only the list has no canvas, but cards can still be opened', async () => {
    getWhiteboard.mockResolvedValue({ items: [], limit: 200 })
    renderPage({ canEdit: true })
    await act(async () => {})

    expect(button()).not.toBeInTheDocument()
    expect(document.querySelector('.brd-card')).toHaveAttribute('tabindex', '0')
  })

  test('the button opens it full screen, for viewers too, and Close returns to it', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    getWhiteboard.mockResolvedValue(empty)
    renderPage({ canEdit: false, columns: [] })
    const open = await screen.findByRole('button', { name: 'Whiteboard' })
    expect(open).toHaveAttribute('data-guide', 'whiteboard')
    await userEvent.click(open)

    expect(screen.getByRole('dialog', { name: 'Whiteboard' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(open).toHaveFocus()
  })
})

describe('BoardPage and a board that is not its own', () => {
  test('nothing of another board is shown or offered', () => {
    state.board = board({ canEdit: true, canManage: true, canShare: true })
    render(<BoardPage boardId={6} boardName="Beta" workspace={workspace()} user={{ name: 'x' }} />)

    expect(screen.queryByText('Sprint')).not.toBeInTheDocument()
    expect(screen.queryByText('Docs')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^(Delete|Column)$/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Invite to team/ })).not.toBeInTheDocument()
    expect(screen.getAllByText('Beta').length).toBeGreaterThan(0)
  })

  test('the reload after adding people is a background one', async () => {
    const { default: userEvent } = await import('@testing-library/user-event')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) })))
    const ws = workspace({ canManageTeam: true })
    ws.people = [sara, { userId: 12, name: 'Dan Kite', email: 'dan@example.com' }]
    state.board = board({ canEdit: true })
    render(<BoardPage boardId={5} workspace={ws} user={{ name: 'x' }} />)
    loads.mockClear()

    await userEvent.click(screen.getByRole('button', { name: 'Add people' }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Dan Kite/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Add 1 member' }))

    expect(loads).toHaveBeenCalledWith(5, { silent: true })
    vi.unstubAllGlobals()
  })
})

describe('BoardPage and live messages', () => {
  test('a card move refetches the whiteboard only for a card on it', async () => {
    getWhiteboard.mockResolvedValue({ ...empty, items: [{ id: 1, name: 'Docs', card: { cardId: 100 }, x: 0, y: 0 }] })
    renderPage({ canEdit: true })
    await screen.findByRole('button', { name: 'Whiteboard' })
    const onChange = connects.mock.lastCall[1]
    getWhiteboard.mockClear()

    await act(async () => { onChange(5, { cardId: 101 }) })
    expect(getWhiteboard).not.toHaveBeenCalled()

    await act(async () => { onChange(5, { cardId: 100 }) })
    expect(getWhiteboard).toHaveBeenCalledTimes(1)

    await act(async () => { onChange(5) })
    expect(getWhiteboard).toHaveBeenCalledTimes(2)
  })
})

describe('BoardPage and a refused move', () => {
  test('says why', async () => {
    moves.mockRejectedValueOnce(Object.assign(new Error('Someone else changed this card first.'), { status: 409 }))
    renderPage({ canEdit: true, columns: [
      { columnId: 1, name: 'Ready', type: 'TODO', position: 1, cards: [{ cardId: 100, title: 'Docs', position: 0 }] },
      { columnId: 2, name: 'Done', type: 'DONE', position: 2, cards: [] },
    ] })
    const data = {}
    const dataTransfer = { setData: (k, v) => { data[k] = v }, getData: k => data[k] }
    fireEvent.dragStart(screen.getByText('Docs').closest('[draggable="true"]'), { dataTransfer })

    await act(async () => {
      fireEvent.drop(screen.getByRole('region', { name: 'Done' }).querySelector('.brd-cards'), { dataTransfer })
    })

    expect(screen.getByText('Someone else changed this card first.')).toBeInTheDocument()
  })
})

describe('BoardPage and a delete that did not happen', () => {
  test('says why for a card', async () => {
    cardDeletes.mockRejectedValueOnce(new Error('Card kept.'))
    renderPage({ canEdit: true })

    fireEvent.click(screen.getByRole('button', { name: 'Delete card' }))
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Confirm delete card' })) })

    expect(screen.getByText('Card kept.')).toBeInTheDocument()
  })

  test('says why for a column', async () => {
    columnDeletes.mockRejectedValueOnce(new Error('The column was not deleted.'))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPage({ canEdit: true })

    fireEvent.click(screen.getByRole('button', { name: 'Column options for Ready' }))
    await act(async () => { fireEvent.click(screen.getByRole('menuitem', { name: 'Delete column' })) })

    expect(screen.getByText('The column was not deleted.')).toBeInTheDocument()
    vi.restoreAllMocks()
  })
})
