-- Phase 1: accounts, owner approval, sessions, friends, blocks.
CREATE EXTENSION IF NOT EXISTS citext;

CREATE TYPE user_role AS ENUM ('owner', 'member');
CREATE TYPE user_status AS ENUM ('pending', 'active', 'rejected', 'suspended');

CREATE TABLE users (
  id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username                  CITEXT NOT NULL UNIQUE,
  display_name              TEXT NOT NULL,
  -- argon2id hash. The plain password is never stored or logged.
  password_hash             TEXT NOT NULL,
  role                      user_role NOT NULL DEFAULT 'member',
  status                    user_status NOT NULL DEFAULT 'pending',
  -- Set when the owner issues a temporary password.
  must_change_password      BOOLEAN NOT NULL DEFAULT FALSE,
  temp_password_expires_at  TIMESTAMPTZ,
  -- Bumped to invalidate every issued access token (password change, suspension).
  token_version             INTEGER NOT NULL DEFAULT 0,
  failed_login_count        INTEGER NOT NULL DEFAULT 0,
  locked_until              TIMESTAMPTZ,
  created_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
  approved_at               TIMESTAMPTZ,
  approved_by               UUID REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT username_format CHECK (username ~ '^[A-Za-z0-9_.]{3,32}$')
);

CREATE INDEX users_status_idx ON users (status, created_at);
-- Only one owner can ever exist.
CREATE UNIQUE INDEX users_single_owner ON users (role) WHERE role = 'owner';

CREATE TABLE refresh_tokens (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  -- SHA-256 of the opaque token; the raw token only lives on the device.
  token_hash   TEXT NOT NULL UNIQUE,
  -- All tokens produced by rotating one login share a family.
  family_id    UUID NOT NULL,
  device_name  TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked_at   TIMESTAMPTZ
);

CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);

CREATE TYPE friend_request_status AS ENUM ('pending', 'accepted', 'declined');

CREATE TABLE friend_requests (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status        friend_request_status NOT NULL DEFAULT 'pending',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  responded_at  TIMESTAMPTZ,
  CONSTRAINT no_self_request CHECK (from_user_id <> to_user_id),
  CONSTRAINT one_request_per_direction UNIQUE (from_user_id, to_user_id)
);

CREATE INDEX friend_requests_to_idx ON friend_requests (to_user_id, status);

-- Each friendship is stored once, with the smaller UUID first.
CREATE TABLE friendships (
  user_a      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b),
  CONSTRAINT ordered_pair CHECK (user_a < user_b)
);

CREATE INDEX friendships_b_idx ON friendships (user_b);

CREATE TABLE blocks (
  blocker_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CONSTRAINT no_self_block CHECK (blocker_id <> blocked_id)
);

-- Security audit trail for owner actions and sensitive account events.
CREATE TABLE audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor_id    UUID REFERENCES users(id) ON DELETE SET NULL,
  target_id   UUID REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
