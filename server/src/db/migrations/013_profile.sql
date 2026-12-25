-- Profile photo + cover (who sees them is each user's choice) and the profile
-- colour (like Telegram's, more colours). Images are small JPEG/PNG/WebP files
-- kept in Postgres; the *_v columns are cache-busting versions (null = none).
ALTER TABLE users
  ADD COLUMN photo_visibility TEXT NOT NULL DEFAULT 'friends'
    CHECK (photo_visibility IN ('everyone', 'friends', 'nobody')),
  ADD COLUMN profile_color TEXT CHECK (profile_color ~ '^[a-z0-9-]{1,24}$'),
  ADD COLUMN avatar_v INT,
  ADD COLUMN cover_v INT;

CREATE TABLE profile_images (
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL CHECK (kind IN ('avatar', 'cover')),
  mime     TEXT NOT NULL,
  data     BYTEA NOT NULL,
  PRIMARY KEY (user_id, kind)
);
