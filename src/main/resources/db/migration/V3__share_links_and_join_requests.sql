-- V3: share links and join requests. Forward-only, additive: no existing table is touched.
--
-- board_invite: a link a team member (or workspace manager) made from a board page. It belongs to the board's TEAM;
--   the board is only where the person lands. Only the SHA-256 of the token is stored (hex, 64 chars): the token
--   itself is shown once at creation and never kept or logged.
-- join_request: a person who used a link that needs a Team Leader's approval. One row per (person, team); an
--   approved request is deleted, a rejected one is kept 7 days so the person sees "declined".
--
-- Deleting a team, a board, a workspace or an account must keep working with these rows present, so every
-- foreign key says what happens: links die with their team, board or creator; a request outlives its board
-- (it only loses the landing place) and its link, and forgets who decided it when that account goes.

CREATE TABLE board_invite
(
    id         bigserial PRIMARY KEY,
    token_hash char(64)    NOT NULL UNIQUE,
    team_id    bigint      NOT NULL REFERENCES team (team_id) ON DELETE CASCADE,
    board_id   bigint      NOT NULL REFERENCES board (board_id) ON DELETE CASCADE,
    created_by bigint      NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    role       varchar(255) NOT NULL CHECK (role IN ('MEMBER', 'VIEWER')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    max_uses   int         NOT NULL CHECK (max_uses BETWEEN 1 AND 100),
    use_count  int         NOT NULL DEFAULT 0,
    revoked    boolean     NOT NULL DEFAULT false
);
CREATE INDEX board_invite_team_idx ON board_invite (team_id);
CREATE INDEX board_invite_created_by_idx ON board_invite (created_by);
CREATE INDEX board_invite_board_idx ON board_invite (board_id);

CREATE TABLE join_request
(
    id             bigserial PRIMARY KEY,
    invited_id     bigint      NOT NULL REFERENCES users (user_id) ON DELETE CASCADE,
    team_id        bigint      NOT NULL REFERENCES team (team_id) ON DELETE CASCADE,
    board_id       bigint      NULL REFERENCES board (board_id) ON DELETE SET NULL,
    invite_id      bigint      NULL REFERENCES board_invite (id) ON DELETE SET NULL,
    requested_role varchar(255) NOT NULL CHECK (requested_role IN ('MEMBER', 'VIEWER')),
    status         varchar(255) NOT NULL CHECK (status IN ('PENDING', 'REJECTED')),
    created_at     timestamptz NOT NULL DEFAULT now(),
    expires_at     timestamptz NOT NULL,
    decided_by     bigint      NULL REFERENCES users (user_id) ON DELETE SET NULL,
    decided_at     timestamptz NULL,
    version        bigint      NOT NULL DEFAULT 0,
    UNIQUE (invited_id, team_id)
);
CREATE INDEX join_request_team_status_idx ON join_request (team_id, status);
CREATE INDEX join_request_board_idx ON join_request (board_id);
CREATE INDEX join_request_invite_idx ON join_request (invite_id);
