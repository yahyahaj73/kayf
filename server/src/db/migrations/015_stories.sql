-- Stories (like Telegram / Snapchat), end-to-end encrypted: the server keeps only
-- the ciphertext and who may fetch it. The key travels to each viewer inside
-- the Olm channel. Expired stories are deleted unless pinned to the profile.
CREATE TABLE stories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  audience    UUID[] NOT NULL,
  size_bytes  INT NOT NULL DEFAULT 0,
  pinned      BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX stories_owner_idx ON stories (owner_id);
CREATE INDEX stories_expiry_idx ON stories (expires_at) WHERE NOT pinned;

CREATE TABLE story_chunks (
  story_id  UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  idx       INT NOT NULL,
  data      BYTEA NOT NULL,
  PRIMARY KEY (story_id, idx)
);

CREATE TABLE story_views (
  story_id   UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  viewer_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  viewed_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, viewer_id)
);
