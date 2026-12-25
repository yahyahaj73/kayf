-- «التحقق بخطوتين» (optional, like Telegram): a second password asked at every
-- new sign-in. The owner can set a replacement from لوحة التحكم.
ALTER TABLE users ADD COLUMN second_password_hash TEXT;
ALTER TABLE users ADD COLUMN second_password_hint TEXT;

-- Calls privacy: friends (default) or only friends I pick.
ALTER TABLE users ADD COLUMN calls_privacy TEXT NOT NULL DEFAULT 'friends'
  CHECK (calls_privacy IN ('friends', 'selected'));
CREATE TABLE privacy_allow (
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  what       TEXT NOT NULL CHECK (what IN ('calls', 'photo')),
  friend_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, what, friend_id)
);

-- Profile photo + cover: a new choice «أشخاص أختارهم» (list in privacy_allow 'photo').
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_photo_visibility_check;
ALTER TABLE users ADD CONSTRAINT users_photo_visibility_check
  CHECK (photo_visibility IN ('everyone', 'friends', 'nobody', 'selected'));

-- «مؤقت المحادثة» for every new chat I start (ms; NULL = off).
ALTER TABLE users ADD COLUMN default_timer_ms BIGINT;
