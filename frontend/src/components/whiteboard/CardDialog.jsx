import React from 'react'
import CardModal from '../CardModal'
import { findCard } from './cards'
import { statusOf } from '../../api/boardStatus'

/** The board's own card dialog, for a card tile. `opened` is it as it was when opened. */
export default function CardDialog({ opened, board, people, canEdit, onSubmit, onReload, onClose }) {
  // The live copy, which may move columns while open.
  const { card, column } = findCard(board, opened.card.cardId) ?? opened
  return (
    <CardModal
      key={card.cardId}
      card={card}
      columnName={column.name}
      status={statusOf(column)}
      people={people}
      readOnly={!canEdit}
      onSubmit={onSubmit}
      onReload={async () => findCard(await onReload?.(), card.cardId)?.card}
      onClose={onClose}
    />
  )
}
