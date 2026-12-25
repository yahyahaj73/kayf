-- Cloud stories + «ذكرياتي»: the media is a cloud file,
-- the details (kind, text, colours…) are sealed. Old E2E stories keep working
-- until they expire.
ALTER TABLE stories ADD COLUMN meta BYTEA;
ALTER TABLE stories ADD COLUMN file_id UUID REFERENCES cloud_files(id) ON DELETE SET NULL;

CREATE TABLE memories (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_id     UUID REFERENCES cloud_files(id) ON DELETE CASCADE,
  meta        BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX memories_user_idx ON memories (user_id, created_at DESC);
