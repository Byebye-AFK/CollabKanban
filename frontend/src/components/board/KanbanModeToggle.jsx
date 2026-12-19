import React from 'react'
import { WarnIcon } from '../shell/icons'
import { COLUMN_TYPE, kanbanUsage } from '../../api/boardStatus'

/**
 * Toolbar switch for the board's Kanban mode, with the running totals
 * against each limit while it is on.
 *
 * The limits come from the board's team: one To do card per teammate,
 * and half that (rounded up) in progress. A board without a team has
 * nothing to measure against, so the switch is disabled there.
 */
export default function KanbanModeToggle({ board, columns, onToggle, disabled = false }) {
  const on = Boolean(board?.kanbanMode)
  const teamSize = board?.teamSize ?? 0
  const noTeam = teamSize === 0
  const usage = on ? kanbanUsage(columns, board) : null

  const title = noTeam
    ? 'Kanban rules need a team on this board'
    : `To do ≤ ${board?.todoLimit ?? teamSize} cards, In progress ≤ ${board?.inProgressLimit} cards (team of ${teamSize})`

  return (
    <div className="brd-kanban">
      <label className="ui-switchrow brd-kanban-switch" title={title}>
        <span>Kanban rules</span>
        <input
          type="checkbox"
          checked={on}
          disabled={disabled || noTeam}
          onChange={e => onToggle?.(e.target.checked)}
          aria-label="Kanban rules"
        />
        <span className="ui-switch" aria-hidden="true" />
      </label>

      {usage && (
        <span className="brd-kanban-usage" aria-live="polite">
          {[
            [COLUMN_TYPE.TODO, 'To do'],
            [COLUMN_TYPE.IN_PROGRESS, 'In progress'],
          ].map(([type, label]) => {
            const { count, limit, over } = usage[type]
            return (
              <span
                key={type}
                className={`brd-kanban-pill${over ? ' is-over' : ''}`}
                title={over ? `${label} is over its limit` : `${label} is within its limit`}
              >
                {over && <WarnIcon size={12} />}
                {label} {count}/{limit}
              </span>
            )
          })}
        </span>
      )}
    </div>
  )
}
