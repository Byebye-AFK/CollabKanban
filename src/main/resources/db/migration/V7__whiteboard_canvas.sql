-- V7: the whiteboard becomes a canvas. Forward-only and additive; the backend being replaced keeps working.
--
-- whiteboard_item gains x, y (canvas units, top left). The default is for the old backend, which may still insert a
--   task while the release rolls out.
-- whiteboard_shape: a note, a piece of text or a box drawn on a board's whiteboard.
-- whiteboard_arrow: joins two tasks or shapes; it goes when either end goes.

-- Wait for the tables however long they are in use, instead of failing the release after 3 seconds.
SET LOCAL lock_timeout = 0;

ALTER TABLE whiteboard_item
    ADD COLUMN x integer NOT NULL DEFAULT 0 CHECK (x BETWEEN -100000 AND 100000),
    ADD COLUMN y integer NOT NULL DEFAULT 0 CHECK (y BETWEEN -100000 AND 100000);

-- Tasks noted down as a list are laid out in its order: tiles of 240 x 96, 24 apart, five to a row.
UPDATE whiteboard_item AS i
SET x = (ordered.n % 5) * 264,
    -- A board holds 200 tasks; the cap only keeps an unexpectedly long one inside the range.
    y = LEAST((ordered.n / 5) * 120, 100000)
FROM (SELECT id, row_number() OVER (PARTITION BY board_id ORDER BY position, id) - 1 AS n
      FROM whiteboard_item) AS ordered
WHERE i.id = ordered.id;

CREATE TABLE whiteboard_shape
(
    id       bigserial PRIMARY KEY,
    board_id bigint     NOT NULL REFERENCES board (board_id) ON DELETE CASCADE,
    kind     varchar(8) NOT NULL CHECK (kind IN ('NOTE', 'TEXT', 'BOX')),
    x        integer    NOT NULL CHECK (x BETWEEN -100000 AND 100000),
    y        integer    NOT NULL CHECK (y BETWEEN -100000 AND 100000),
    width    integer    NOT NULL CHECK (width BETWEEN 40 AND 4000),
    height   integer    NOT NULL CHECK (height BETWEEN 40 AND 4000),
    text     text       NOT NULL DEFAULT '' CHECK (char_length(text) <= 2000),
    color    varchar(8) NOT NULL CHECK (color IN ('YELLOW', 'BLUE', 'GREEN', 'PINK', 'PURPLE', 'GRAY')),
    version  bigint     NOT NULL DEFAULT 0
);
CREATE INDEX whiteboard_shape_board_idx ON whiteboard_shape (board_id);

CREATE TABLE whiteboard_arrow
(
    id            bigserial PRIMARY KEY,
    board_id      bigint NOT NULL REFERENCES board (board_id) ON DELETE CASCADE,
    from_item_id  bigint NULL REFERENCES whiteboard_item (id) ON DELETE CASCADE,
    from_shape_id bigint NULL REFERENCES whiteboard_shape (id) ON DELETE CASCADE,
    to_item_id    bigint NULL REFERENCES whiteboard_item (id) ON DELETE CASCADE,
    to_shape_id   bigint NULL REFERENCES whiteboard_shape (id) ON DELETE CASCADE,
    CHECK (num_nonnulls(from_item_id, from_shape_id) = 1),
    CHECK (num_nonnulls(to_item_id, to_shape_id) = 1),
    -- Never from a thing to itself. A comparison with null passes a check.
    CHECK (from_item_id <> to_item_id),
    CHECK (from_shape_id <> to_shape_id)
);
-- One arrow from a thing to another. Ids start at 1, so 0 stands for "none"; UNIQUE NULLS NOT DISTINCT would say
-- the same but needs PostgreSQL 15.
CREATE UNIQUE INDEX whiteboard_arrow_ends_key ON whiteboard_arrow
    (COALESCE(from_item_id, 0), COALESCE(from_shape_id, 0), COALESCE(to_item_id, 0), COALESCE(to_shape_id, 0));
CREATE INDEX whiteboard_arrow_from_item_idx ON whiteboard_arrow (from_item_id);
CREATE INDEX whiteboard_arrow_board_idx ON whiteboard_arrow (board_id);
CREATE INDEX whiteboard_arrow_from_shape_idx ON whiteboard_arrow (from_shape_id);
CREATE INDEX whiteboard_arrow_to_item_idx ON whiteboard_arrow (to_item_id);
CREATE INDEX whiteboard_arrow_to_shape_idx ON whiteboard_arrow (to_shape_id);
