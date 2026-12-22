-- V5: profile pictures. Forward-only and additive, so it applies cleanly to an existing database.
--
-- users.avatar_token: the public, unguessable name of the current picture (GET /avatars/{token}); NULL means none.
--   It lives on users so that names and picture links load together, without touching the image bytes.
-- user_avatars: the processed 256x256 JPEG, one per account, gone with the account.

ALTER TABLE users ADD COLUMN avatar_token uuid NULL UNIQUE;

CREATE TABLE user_avatars
(
    user_id bigint PRIMARY KEY REFERENCES users (user_id) ON DELETE CASCADE,
    image   bytea NOT NULL
);
