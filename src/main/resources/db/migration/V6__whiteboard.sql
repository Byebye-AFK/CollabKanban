-- V6: the team whiteboard, and card descriptions as long as the form allows. Forward-only; existing rows keep
-- their values.
--
-- whiteboard_item: a task someone noted down on a board. Pushing it makes a card and remembers it in card_id;
--   UNIQUE means one card per task. No card_id means the task is still waiting, so deleting the card (on its own, or
--   with its column) puts the task back to waiting. Tasks go with their board; they outlive the account that wrote them.

-- Wait for the card table however long it is in use, instead of failing the release after 3 seconds.
SET LOCAL lock_timeout = 0;

-- The card form always allowed 2000 characters while the column held 255.
ALTER TABLE card ALTER COLUMN description TYPE text;
ALTER TABLE card ADD CONSTRAINT card_description_length_check CHECK (char_length(description) <= 2000);

CREATE TABLE whiteboard_item
(
    id               bigserial PRIMARY KEY,
    board_id         bigint       NOT NULL REFERENCES board (board_id) ON DELETE CASCADE,
    task_name        varchar(255) NOT NULL,
    task_description text         NULL CHECK (char_length(task_description) <= 2000),
    card_id          bigint       NULL UNIQUE REFERENCES card (card_id) ON DELETE SET NULL,
    position         bigint       NOT NULL,
    created_by       bigint       NULL REFERENCES users (user_id) ON DELETE SET NULL,
    created_at       timestamptz  NOT NULL DEFAULT now(),
    version          bigint       NOT NULL DEFAULT 0
);
CREATE INDEX whiteboard_item_board_position_idx ON whiteboard_item (board_id, position);
-- So that deleting an account does not scan every whiteboard.
CREATE INDEX whiteboard_item_created_by_idx ON whiteboard_item (created_by);
