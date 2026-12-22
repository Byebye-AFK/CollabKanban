import React, { useId, useState } from 'react'
import { BoardIcon, Chevron, Icon, GLYPHS, PlusIcon } from '../shell/icons'
import CreateBoardModal from '../board/CreateBoardModal'
import CreateTeamModal from '../teams/CreateTeamModal'
import { createBoardIn } from '../../api/createBoardIn'
import { canCreateBoardAnywhereIn, REASONS } from '../../api/capabilities'
import { getRecent, relativeTime } from '../../api/dashboardApi'
import { recentBoards, recentTeams } from '../../api/recentApi'
import { teamHomes } from '../../api/teamsApi'

function Panel({ title, action, guide, disabledReason, onCreate, empty, children }) {
  const reasonId = useId()
  return (
    <section className="app-panel ui-in" aria-label={title}>
      <div className="app-panel-head">
        <h2 className="app-panel-title">{title}</h2>
        <div className="app-panel-actions">
          <button
            type="button"
            className="ui-btn"
            data-guide={guide}
            disabled={Boolean(disabledReason)}
            title={disabledReason}
            aria-describedby={disabledReason ? reasonId : undefined}
            onClick={onCreate}
          >
            <PlusIcon size={12} />
            {action}
          </button>
          {disabledReason && <span id={reasonId} className="sr-only">{disabledReason}</span>}
        </div>
      </div>
      {children.length > 0
        ? <div className="dsh-recent-list">{children}</div>
        : <div className="ui-empty">{empty}</div>}
    </section>
  )
}

function Row({ icon, name, where, meta, onClick }) {
  return (
    <button type="button" className="dsh-boardrow" onClick={onClick}>
      {icon}
      <span className="dsh-recent-text">
        <span className="dsh-recent-name">{name}</span>
        <span className="dsh-boardmeta">{where}</span>
      </span>
      <span className="dsh-boardmeta">{meta}</span>
      <Chevron size={12} />
    </button>
  )
}

function NewBoardDialog({ homes, onOpenBoard, onClose }) {
  const [workspace, setWorkspace] = useState(homes[0])
  return (
    <CreateBoardModal
      workspace={workspace}
      workspaces={homes}
      onWorkspaceChange={setWorkspace}
      onSubmit={values => createBoardIn(workspace, values, onOpenBoard)}
      onClose={onClose}
    />
  )
}

/**
 * Recent boards and Recent teams, side by side, each with the button that
 * makes a new one. `onCreateTeam({name, workspaceId})` resolves on success
 * and rejects with a message for the dialog to show.
 */
export default function RecentPanels({ workspaces, onOpenBoard, onOpenTeam, onCreateTeam }) {
  const [creating, setCreating] = useState(null)
  const visits = getRecent()
  const boards = recentBoards(workspaces, visits)
  const teams = recentTeams(workspaces, visits)
  const boardHomes = workspaces.filter(canCreateBoardAnywhereIn)
  const teamHomeList = teamHomes(workspaces)
  const blocked = (homes, reason) => {
    if (homes.length > 0) return undefined
    return workspaces.length === 0 ? REASONS.noWorkspace : reason
  }

  return (
    <div className="dsh-recent">
      <Panel
        title="Recent boards"
        action="New board"
        guide="new-board"
        disabledReason={blocked(boardHomes, REASONS.createBoard)}
        onCreate={() => setCreating('board')}
        empty="No boards yet."
      >
        {boards.map(b => (
          <Row
            key={b.boardId}
            icon={<BoardIcon size={15} />}
            name={b.name}
            where={b.workspaceName}
            meta={b.lastVisitedAt ? relativeTime(b.lastVisitedAt) : 'Not opened yet'}
            onClick={() => onOpenBoard?.(b.boardId, b.workspace)}
          />
        ))}
      </Panel>

      <Panel
        title="Recent teams"
        action="New team"
        guide="new-team"
        disabledReason={blocked(teamHomeList, REASONS.createTeam)}
        onCreate={() => setCreating('team')}
        empty="No teams yet."
      >
        {teams.map(t => (
          <Row
            key={`${t.workspaceId}-${t.id}`}
            icon={<Icon paths={GLYPHS.teams} size={15} />}
            name={t.name}
            where={t.workspaceName}
            meta={`${t.memberCount} ${t.memberCount === 1 ? 'member' : 'members'}`}
            onClick={() => onOpenTeam?.(t)}
          />
        ))}
      </Panel>

      {creating === 'board' && (
        <NewBoardDialog homes={boardHomes} onOpenBoard={onOpenBoard} onClose={() => setCreating(null)} />
      )}
      {creating === 'team' && (
        <CreateTeamModal workspaces={teamHomeList} onSubmit={onCreateTeam} onClose={() => setCreating(null)} />
      )}
    </div>
  )
}
