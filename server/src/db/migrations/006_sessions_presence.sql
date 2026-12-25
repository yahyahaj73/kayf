-- Sessions (one per login, like Telegram's "Devices"), last seen + its privacy.

CREATE TABLE sessions (
  id              UUID PRIMARY KEY,            -- = refresh_tokens.family_id
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_name     TEXT,
  platform        TEXT,                        -- android / web / ios
  app_version     TEXT,
  user_agent      TEXT,
  ip              TEXT,
  country         TEXT,
  city            TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at      TIMESTAMPTZ
);
CREATE INDEX sessions_user_idx ON sessions (user_id) WHERE revoked_at IS NULL;

-- Logins made before this migration become sessions too.
INSERT INTO sessions (id, user_id, device_name, created_at, last_active_at)
SELECT family_id, user_id, max(device_name), min(created_at), max(created_at)
  FROM refresh_tokens
 WHERE revoked_at IS NULL AND expires_at > now()
 GROUP BY family_id, user_id
ON CONFLICT DO NOTHING;

ALTER TABLE users ADD COLUMN last_seen_at TIMESTAMPTZ;

-- «آخر ظهور ومتصل الآن»: who may see it, plus exceptions.
CREATE TABLE privacy_settings (
  user_id    UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  last_seen  TEXT NOT NULL DEFAULT 'friends' CHECK (last_seen IN ('friends', 'nobody'))
);

CREATE TABLE privacy_exceptions (
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  other_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind      TEXT NOT NULL CHECK (kind IN ('always', 'never')),
  PRIMARY KEY (user_id, other_id)
);
