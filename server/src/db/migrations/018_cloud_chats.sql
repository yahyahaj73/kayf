-- Cloud chats: like Telegram's normal chats. Messages and
-- media live on the server, sealed at rest (AES-256-GCM, key outside the DB),
-- so every device of an account sees the same chats. The old end-to-end tables
-- stay (switched off, kept for a possible «secret chat» later).

-- One row per message. user_a < user_b is the chat; the content is sealed.
CREATE TABLE messages (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_a      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sender_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id   TEXT NOT NULL,
  kind        TEXT NOT NULL,                 -- text / file / call / system
  body        BYTEA NOT NULL,                -- sealed JSON
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ,                   -- «مؤقت المحادثة»
  CHECK (user_a < user_b),
  UNIQUE (sender_id, client_id)
);
CREATE INDEX messages_chat_idx ON messages (user_a, user_b, created_at DESC);
CREATE INDEX messages_expiry_idx ON messages (expires_at) WHERE expires_at IS NOT NULL;

-- «حذف من عندي».
CREATE TABLE message_hidden (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_id  UUID NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, message_id)
);

-- My side of a chat: read up to, pinned, archived, cleared, marked unread.
CREATE TABLE chat_state (
  user_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  peer_id      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at      TIMESTAMPTZ NOT NULL DEFAULT 'epoch',
  pinned_at    TIMESTAMPTZ,
  archived     BOOLEAN NOT NULL DEFAULT false,
  cleared_at   TIMESTAMPTZ NOT NULL DEFAULT 'epoch',
  marked_unread BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, peer_id)
);

-- Shared by both people: «مؤقت المحادثة» (ms) and «تعطيل المشاركة».
CREATE TABLE chat_settings (
  user_a      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b      UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  timer_ms    BIGINT,
  no_share    BOOLEAN NOT NULL DEFAULT false,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b)
);

-- Media, in 1 MB sealed chunks (uploaded piece by piece, up to 500 MB).
CREATE TABLE cloud_files (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  size_bytes  BIGINT NOT NULL,
  mime        TEXT NOT NULL,
  chunks      INTEGER NOT NULL,
  complete    BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE cloud_file_chunks (
  file_id  UUID NOT NULL REFERENCES cloud_files(id) ON DELETE CASCADE,
  idx      INTEGER NOT NULL,
  data     BYTEA NOT NULL,
  PRIMARY KEY (file_id, idx)
);
-- Who else may download a file (the friend it was sent to, a story's audience…).
CREATE TABLE cloud_file_access (
  file_id  UUID NOT NULL REFERENCES cloud_files(id) ON DELETE CASCADE,
  user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (file_id, user_id)
);

-- «الرسائل المحوّلة» privacy (owner's default: name + link to the account).
-- none = «مُحوَّلة» only · name = the name, not tappable · link = the name opens the account.
ALTER TABLE users ADD COLUMN forward_privacy TEXT NOT NULL DEFAULT 'link'
  CHECK (forward_privacy IN ('none', 'name', 'link'));
