-- «خلفية المحادثة» sent to the friend: one row per person who sees it. Only the
-- viewer can keep or remove it; my own wallpapers stay on my phone.
CREATE TABLE chat_walls (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  peer_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  wall        BYTEA NOT NULL,
  file_id     UUID REFERENCES cloud_files(id) ON DELETE CASCADE,
  kept        BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, peer_id)
);
CREATE INDEX chat_walls_file_idx ON chat_walls (file_id) WHERE file_id IS NOT NULL;
