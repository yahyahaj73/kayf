-- «كتم» like Telegram: messages from this friend arrive silently (no push)
-- until `until` (NULL = always). Only the person who muted sees it.
CREATE TABLE chat_mutes (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  friend_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  until      TIMESTAMPTZ,
  PRIMARY KEY (user_id, friend_id)
);
