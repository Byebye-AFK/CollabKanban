/** The board's cards, each with the column holding it. */
export const boardCards = board => (board?.columns ?? []).flatMap(
  column => (column.cards ?? []).map(card => ({ card, column })),
)

export const findCard = (board, cardId) => boardCards(board).find(c => c.card.cardId === cardId) ?? null
