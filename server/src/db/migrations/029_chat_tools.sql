-- «الرسائل المحفوظة»: a chat with myself.
ALTER TABLE messages DROP CONSTRAINT messages_check;
ALTER TABLE messages ADD CONSTRAINT messages_pair CHECK (user_a <= user_b);

-- «موقع مباشر»: until when it moves, and what the phone's service proves itself
-- with (only a hash). Both are emptied when it ends.
ALTER TABLE messages ADD COLUMN live_until TIMESTAMPTZ;
ALTER TABLE messages ADD COLUMN live_token BYTEA;
CREATE INDEX messages_live_idx ON messages (live_until) WHERE live_until IS NOT NULL;

-- «قفل المحادثة»: its notifications don't say who wrote.
ALTER TABLE chat_state ADD COLUMN locked BOOLEAN NOT NULL DEFAULT false;

-- «الردود السريعة» of an account (sealed JSON list).
CREATE TABLE quick_replies (
  user_id  UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  body     BYTEA NOT NULL
);

-- Reference numbers for the administration: one per account and device. They
-- outlive the account, so a number is never given to anyone else.
CREATE TABLE device_refs (
  ref          INTEGER PRIMARY KEY,
  user_id      UUID NOT NULL,
  device       BYTEA NOT NULL,             -- hash of what the phone sent
  username     TEXT NOT NULL,
  device_name  TEXT,
  platform     TEXT,
  first_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device)
);

-- Stickers: packs brought from a Telegram link, shared by everyone here.
CREATE TABLE sticker_packs (
  name      TEXT PRIMARY KEY,
  title     TEXT NOT NULL,
  added_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE stickers (
  id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pack    TEXT NOT NULL REFERENCES sticker_packs(name) ON DELETE CASCADE,
  idx     INTEGER NOT NULL,
  emoji   TEXT NOT NULL,
  kind    TEXT NOT NULL CHECK (kind IN ('static', 'animated', 'video')),
  width   INTEGER NOT NULL,
  height  INTEGER NOT NULL,
  data    BYTEA NOT NULL,
  still   BYTEA,                           -- a still picture of a video sticker
  UNIQUE (pack, idx)
);
CREATE TABLE user_sticker_packs (
  user_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pack      TEXT NOT NULL REFERENCES sticker_packs(name) ON DELETE CASCADE,
  added_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, pack)
);
