-- In-app updates for the Android app.
-- CI uploads every build as a draft; only the owner can publish it.

CREATE TYPE release_status AS ENUM ('draft', 'published', 'archived', 'withdrawn');

CREATE TABLE app_releases (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  version_code    INTEGER NOT NULL UNIQUE CHECK (version_code > 0),
  version_name    TEXT NOT NULL,
  size_bytes      INTEGER NOT NULL CHECK (size_bytes > 0),
  sha256          TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  -- SHA-256 of the signing certificate reported by CI. The phone checks the
  -- real signature itself before installing.
  signer_sha256   TEXT NOT NULL CHECK (signer_sha256 ~ '^[0-9a-f]{64}$'),
  status          release_status NOT NULL DEFAULT 'draft',
  mandatory       BOOLEAN NOT NULL DEFAULT FALSE,
  -- Set once a release was ever published as mandatory: anyone older than
  -- it must update, even after newer optional releases.
  was_mandatory   BOOLEAN NOT NULL DEFAULT FALSE,
  notes           TEXT NOT NULL DEFAULT '',
  commit_sha      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  published_at    TIMESTAMPTZ
);

-- At most one published release at a time.
CREATE UNIQUE INDEX app_releases_one_published ON app_releases (status) WHERE status = 'published';

-- APK bytes live in their own table so listing releases never loads them.
-- Old files are pruned (only the newest two + the published one are kept).
CREATE TABLE app_release_files (
  release_id  UUID PRIMARY KEY REFERENCES app_releases(id) ON DELETE CASCADE,
  data        BYTEA NOT NULL
);
