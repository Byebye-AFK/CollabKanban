-- V8: indexes for the two lookups every board load makes: the columns of a board and the cards of a column.
-- Forward-only and additive; the backend being replaced keeps working.

-- Wait for the tables however long they are in use, instead of failing the release after 3 seconds.
SET LOCAL lock_timeout = 0;

CREATE INDEX IF NOT EXISTS card_column_idx ON card (column_id);
CREATE INDEX IF NOT EXISTS colum_board_idx ON colum (board_id);
