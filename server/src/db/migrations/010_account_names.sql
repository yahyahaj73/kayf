-- «الحساب»: first / last name, bio, a public username that can change, and a
-- private login name (never shown to anyone) that is only used to sign in.
ALTER TABLE users ADD COLUMN login_name CITEXT;
UPDATE users SET login_name = username;
ALTER TABLE users ALTER COLUMN login_name SET NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_login_name_key UNIQUE (login_name);
ALTER TABLE users ADD CONSTRAINT login_name_format CHECK (login_name ~ '^[A-Za-z0-9_.]{3,32}$');
-- Existing accounts still sign in with their (public) username: each user is
-- asked once to pick a new, private login name.
ALTER TABLE users ADD COLUMN login_name_chosen BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users ADD COLUMN first_name TEXT;
ALTER TABLE users ADD COLUMN last_name TEXT;
ALTER TABLE users ADD COLUMN bio TEXT CHECK (char_length(bio) <= 140);
UPDATE users SET first_name = display_name;

-- A name I give a friend (like renaming a contact in Telegram). Only I see it;
-- it replaces their name everywhere on my side, notifications included.
CREATE TABLE friend_names (
  owner_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name       TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 64),
  PRIMARY KEY (owner_id, friend_id)
);
