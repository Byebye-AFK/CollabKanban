import { canCreateBoardAnywhereIn } from '../../api/capabilities'
import { teamHomes } from '../../api/teamsApi'

const NEEDS_WORKSPACE = 'Available once you have a workspace.'

/** The home page's part of the guide, worded for what this person can do now. */
export function homeSteps(workspaces = []) {
  const note = (canCreate, reason) => {
    if (workspaces.length === 0) return NEEDS_WORKSPACE
    return canCreate ? undefined : reason
  }
  return [
    {
      target: '[data-guide="new-workspace"]',
      title: 'Start with a workspace',
      body: 'A workspace is the home for your teams and boards. Press New workspace and give it a name.',
    },
    {
      target: '[data-guide="new-team"]',
      title: 'Add a team',
      body: 'A team decides who can work on which boards. Press New team, then add people to it.',
      note: note(teamHomes(workspaces).length > 0, 'In your workspaces, a workspace manager creates teams.'),
    },
    {
      target: '[data-guide="new-board"]',
      title: 'Create a board',
      body: 'A board holds your work as cards in columns. Press New board, name it and pick its team.',
      note: note(
        workspaces.some(canCreateBoardAnywhereIn),
        'In your workspaces, a Team Leader or workspace manager creates boards.',
      ) ?? 'Next, open a board and we will show you how to move a card.',
    },
  ]
}

export const MOVABLE_CARD = '.brd-col .brd-card[draggable="true"]'

const WHITEBOARD_STEP = {
  target: '[data-guide="whiteboard"]',
  title: 'Put everything on the whiteboard',
  body: 'Open the whiteboard and type what needs doing, one task per line. Arrange tasks with notes, boxes and arrows, and push a task to To do when it is ready.',
}

/** The board's part: the whiteboard, for someone who can edit it, then moving a card. */
export function boardSteps({ whiteboard = false } = {}) {
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches
  return [
    ...(whiteboard ? [WHITEBOARD_STEP] : []),
    {
      target: MOVABLE_CARD,
      demo: 'drag',
      title: 'Move a card',
      body: 'Drag a card to another column as the work moves along. Everyone on the board sees it move.',
      note: isTouch ? 'Moving cards works best on a computer with a mouse or trackpad.' : undefined,
    },
  ]
}
