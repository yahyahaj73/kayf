-- «حذف حسابي»: the account row and everything tied to it is deleted at once
-- (cascade). What stays: the display name and the ids of the people who were
-- friends, so their apps can keep the old chat and show «الحساب محذوف».
-- The username is free again; chats are keyed by user id, so a new account
-- with the same username never inherits them.
CREATE TABLE deleted_accounts (
  id            UUID PRIMARY KEY,
  display_name  TEXT NOT NULL,
  friend_ids    UUID[] NOT NULL DEFAULT '{}',
  deleted_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX deleted_accounts_friends_idx ON deleted_accounts USING GIN (friend_ids);
