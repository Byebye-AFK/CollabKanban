-- V4: who has proved they own their email, and a way to end every token of one account. Additive, forward-only.
--
-- email_verified: anyone can sign up with a password for any email, so those accounts start unverified. Signing in
--   with Google proves ownership. Existing rows without a password can only have been made by a Google sign-in.
-- token_version: every token carries the version it was issued for. Raising it ends all earlier tokens. Tokens
--   issued before this release carry none and count as 0, so existing accounts must start at 0.

ALTER TABLE users
    ADD COLUMN email_verified boolean NOT NULL DEFAULT false,
    ADD COLUMN token_version  integer NOT NULL DEFAULT 0;

UPDATE users SET email_verified = true WHERE password IS NULL;
